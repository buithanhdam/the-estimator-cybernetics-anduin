import crypto from 'node:crypto'
import type { NextFunction, Request, Response } from 'express'

export interface RateLimitConfig {
  bucket: string
  limit: number
  windowMs: number
}

interface WindowCounter {
  count: number
  resetAt: number
}

interface StrikeState {
  count: number
  resetAt: number
}

interface BlockState {
  until: number
  strikes: number
}

const MAX_TRACKED_ENTRIES = 10_000
const STRIKE_WINDOW_MS = 10 * 60 * 1000
const AUTH_FAIL_WINDOW_MS = 15 * 60 * 1000
const MAX_AUTH_FAILURES = 5
const MAX_STRIKES_BEFORE_BLOCK = 3
const BASE_BLOCK_MS = 15 * 60 * 1000
const SESSION_TTL_MS = 12 * 60 * 60 * 1000

const rateBuckets = new Map<string, WindowCounter>()
const strikeMap = new Map<string, StrikeState>()
const authFailMap = new Map<string, StrikeState>()
const ipBlockMap = new Map<string, BlockState>()
const revokedTokens = new Map<string, number>()
const activeLlmByIp = new Map<string, number>()

let inFlightDb = 0
let inFlightLlm = 0
const MAX_IN_FLIGHT_DB = 25
const MAX_IN_FLIGHT_LLM = 4

const SESSION_SIGNING_SECRET = (() => {
  const fromEnv = process.env.SESSION_SECRET?.trim()
  if (fromEnv && fromEnv.length >= 16) return fromEnv
  return crypto.randomBytes(32).toString('hex')
})()

const cleanupTimer = setInterval(() => {
  const now = Date.now()
  for (const [k, v] of rateBuckets) if (v.resetAt <= now) rateBuckets.delete(k)
  for (const [k, v] of strikeMap) if (v.resetAt <= now) strikeMap.delete(k)
  for (const [k, v] of authFailMap) if (v.resetAt <= now) authFailMap.delete(k)
  for (const [k, v] of ipBlockMap) if (v.until <= now) ipBlockMap.delete(k)
  for (const [k, exp] of revokedTokens) if (exp <= now) revokedTokens.delete(k)
}, 60_000)
cleanupTimer.unref()

function trimMapIfNeeded<V>(map: Map<string, V>) {
  if (map.size < MAX_TRACKED_ENTRIES) return
  const firstKey = map.keys().next().value
  if (firstKey !== undefined) map.delete(firstKey)
}

export function getClientIp(req: Request): string {
  const raw = (req.ip || req.socket.remoteAddress || 'unknown').trim()
  const normalized = raw.startsWith('::ffff:') ? raw.slice(7) : raw
  return normalized.slice(0, 64) || 'unknown'
}

export function getIpBlockRemainingSeconds(ip: string): number {
  const entry = ipBlockMap.get(ip)
  if (!entry) return 0
  const remaining = entry.until - Date.now()
  if (remaining <= 0) {
    ipBlockMap.delete(ip)
    return 0
  }
  return Math.ceil(remaining / 1000)
}

function blockIp(ip: string, multiplier = 1) {
  trimMapIfNeeded(ipBlockMap)
  const prev = ipBlockMap.get(ip)
  const strikes = (prev?.strikes ?? 0) + 1
  const duration = Math.min(BASE_BLOCK_MS * multiplier * strikes, 60 * 60 * 1000)
  ipBlockMap.set(ip, { until: Date.now() + duration, strikes })
}

export function recordSpamStrike(ip: string) {
  const now = Date.now()
  trimMapIfNeeded(strikeMap)
  const cur = strikeMap.get(ip)
  if (!cur || cur.resetAt <= now) {
    strikeMap.set(ip, { count: 1, resetAt: now + STRIKE_WINDOW_MS })
    return
  }
  cur.count += 1
  if (cur.count >= MAX_STRIKES_BEFORE_BLOCK) {
    strikeMap.delete(ip)
    blockIp(ip, 1)
  }
}

export function recordFailedAuthAttempt(ip: string): { blocked: boolean; retryAfterSeconds: number; attemptsLeft: number } {
  const now = Date.now()
  trimMapIfNeeded(authFailMap)
  const cur = authFailMap.get(ip)
  if (!cur || cur.resetAt <= now) {
    authFailMap.set(ip, { count: 1, resetAt: now + AUTH_FAIL_WINDOW_MS })
    return { blocked: false, retryAfterSeconds: 0, attemptsLeft: MAX_AUTH_FAILURES - 1 }
  }
  cur.count += 1
  if (cur.count >= MAX_AUTH_FAILURES) {
    authFailMap.delete(ip)
    blockIp(ip, 1)
    return { blocked: true, retryAfterSeconds: getIpBlockRemainingSeconds(ip), attemptsLeft: 0 }
  }
  return { blocked: false, retryAfterSeconds: 0, attemptsLeft: MAX_AUTH_FAILURES - cur.count }
}

export function clearFailedAuthAttempts(ip: string) {
  authFailMap.delete(ip)
}

export function checkRateLimit(bucket: string, key: string, limit: number, windowMs: number) {
  const now = Date.now()
  const mapKey = `${bucket}:${key}`
  trimMapIfNeeded(rateBuckets)
  const cur = rateBuckets.get(mapKey)
  if (!cur || cur.resetAt <= now) {
    const resetAt = now + windowMs
    rateBuckets.set(mapKey, { count: 1, resetAt })
    return { allowed: true, limit, remaining: Math.max(0, limit - 1), resetAt, retryAfterSeconds: 0 }
  }
  cur.count += 1
  const remaining = Math.max(0, limit - cur.count)
  if (cur.count > limit) {
    return {
      allowed: false,
      limit,
      remaining: 0,
      resetAt: cur.resetAt,
      retryAfterSeconds: Math.max(1, Math.ceil((cur.resetAt - now) / 1000)),
    }
  }
  return { allowed: true, limit, remaining, resetAt: cur.resetAt, retryAfterSeconds: 0 }
}

export function ipBlockMiddleware(req: Request, res: Response, next: NextFunction) {
  const ip = getClientIp(req)
  const blockedFor = getIpBlockRemainingSeconds(ip)
  if (blockedFor > 0) {
    res.setHeader('Retry-After', String(blockedFor))
    res.status(429).json({
      error: `Too many invalid or rapid requests from your IP. Temporarily blocked for ${blockedFor}s.`,
      retryAfterSeconds: blockedFor,
      blocked: true,
    })
    return
  }
  next()
}

export function createRateLimitMiddleware(cfg: RateLimitConfig) {
  return (req: Request, res: Response, next: NextFunction) => {
    const ip = getClientIp(req)
    const status = checkRateLimit(cfg.bucket, ip, cfg.limit, cfg.windowMs)
    res.setHeader('X-RateLimit-Limit', String(status.limit))
    res.setHeader('X-RateLimit-Remaining', String(status.remaining))
    res.setHeader('X-RateLimit-Reset', String(Math.ceil(status.resetAt / 1000)))
    if (!status.allowed) {
      recordSpamStrike(ip)
      const blockSec = getIpBlockRemainingSeconds(ip)
      const waitSec = Math.max(status.retryAfterSeconds, blockSec)
      res.setHeader('Retry-After', String(waitSec))
      res.status(429).json({
        error: blockSec > 0
          ? `Repeated spam detected from your IP. Access blocked for ${waitSec}s.`
          : `Rate limit exceeded (${cfg.bucket}). Please retry in ${waitSec}s.`,
        retryAfterSeconds: waitSec,
        blocked: blockSec > 0,
      })
      return
    }
    next()
  }
}

export function dbOverloadGuard(_req: Request, res: Response, next: NextFunction) {
  if (inFlightDb >= MAX_IN_FLIGHT_DB) {
    res.setHeader('Retry-After', '5')
    res.status(503).json({ error: 'Server is busy handling database traffic. Please retry in a few seconds.' })
    return
  }
  inFlightDb += 1
  let released = false
  const release = () => {
    if (!released) {
      released = true
      inFlightDb = Math.max(0, inFlightDb - 1)
    }
  }
  res.on('finish', release)
  res.on('close', release)
  next()
}

export function acquireLlmSlot(ip: string): { ok: true; release: () => void } | { ok: false; status: number; error: string } {
  if ((activeLlmByIp.get(ip) ?? 0) >= 1) {
    return { ok: false, status: 429, error: 'An AI scope parse is already running for your IP. Please wait for it to finish.' }
  }
  if (inFlightLlm >= MAX_IN_FLIGHT_LLM) {
    return { ok: false, status: 503, error: 'AI parser is at capacity right now. Please retry in a few seconds.' }
  }
  inFlightLlm += 1
  activeLlmByIp.set(ip, (activeLlmByIp.get(ip) ?? 0) + 1)
  let released = false
  return {
    ok: true,
    release: () => {
      if (released) return
      released = true
      inFlightLlm = Math.max(0, inFlightLlm - 1)
      const cur = activeLlmByIp.get(ip) ?? 0
      if (cur <= 1) activeLlmByIp.delete(ip)
      else activeLlmByIp.set(ip, cur - 1)
    },
  }
}

export function getEnvAccessKey(): string {
  return process.env.ACCESS_KEY?.trim() ?? ''
}

export function verifyAccessKey(candidate: string, expectedEnvKey: string): boolean {
  if (!candidate || !expectedEnvKey) return false
  const a = crypto.createHash('sha256').update(candidate, 'utf8').digest()
  const b = crypto.createHash('sha256').update(expectedEnvKey, 'utf8').digest()
  return crypto.timingSafeEqual(a, b)
}

export function keyGenerationFingerprint(storedValue: string): string {
  return crypto.createHash('sha256').update(storedValue, 'utf8').digest('hex').slice(0, 12)
}

interface SessionPayload {
  sub: 'estimator'
  jti: string
  iat: number
  exp: number
  gen: string
}

function b64urlEncode(input: Buffer | string): string {
  return Buffer.from(input).toString('base64url')
}

function signHmac(data: string): string {
  return crypto.createHmac('sha256', SESSION_SIGNING_SECRET).update(data).digest('base64url')
}

export function issueSessionToken(keyGen: string): { token: string; expiresAt: number } {
  const now = Date.now()
  const expiresAt = now + SESSION_TTL_MS
  const payload: SessionPayload = {
    sub: 'estimator',
    jti: crypto.randomBytes(16).toString('hex'),
    iat: now,
    exp: expiresAt,
    gen: keyGen,
  }
  const encoded = b64urlEncode(JSON.stringify(payload))
  const sig = signHmac(encoded)
  return { token: `${encoded}.${sig}`, expiresAt }
}

export function extractBearerToken(authHeader: string | undefined): string {
  if (!authHeader) return ''
  const match = authHeader.match(/^Bearer\s+([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/)
  return match ? match[1] : ''
}

export function verifySessionToken(authHeader: string | undefined, expectedGen: string): SessionPayload | null {
  if (!expectedGen) return null
  const token = extractBearerToken(authHeader)
  if (!token) return null
  const dot = token.indexOf('.')
  if (dot <= 0) return null
  const encoded = token.slice(0, dot)
  const providedSig = token.slice(dot + 1)
  const expectedSig = signHmac(encoded)
  const a = Buffer.from(providedSig, 'utf8')
  const b = Buffer.from(expectedSig, 'utf8')
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null
  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SessionPayload
    if (payload.sub !== 'estimator') return null
    if (typeof payload.exp !== 'number' || payload.exp <= Date.now()) return null
    if (payload.gen !== expectedGen) return null
    if (typeof payload.jti !== 'string' || revokedTokens.has(payload.jti)) return null
    return payload
  } catch {
    return null
  }
}

export function revokeSessionToken(authHeader: string | undefined, expectedGen: string) {
  const payload = verifySessionToken(authHeader, expectedGen)
  if (payload) {
    trimMapIfNeeded(revokedTokens)
    revokedTokens.set(payload.jti, payload.exp)
  }
}
