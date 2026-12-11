import 'dotenv/config'
import express from 'express'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  addActual,
  addEstimate,
  createRequest,
  getRequest,
  isDbConfigured,
  listActuals,
  listEstimates,
  listRequests,
  replaceDocuments,
  setRequestStatus,
} from './server/db.ts'
import { isLlmConfigured, parseIntakeWithLlm } from './server/llm.ts'
import {
  acquireLlmSlot,
  clearFailedAuthAttempts,
  createRateLimitMiddleware,
  dbOverloadGuard,
  getClientIp,
  getEnvAccessKey,
  getIpBlockRemainingSeconds,
  ipBlockMiddleware,
  issueSessionToken,
  keyGenerationFingerprint,
  recordFailedAuthAttempt,
  revokeSessionToken,
  verifyAccessKey,
  verifySessionToken,
} from './server/security.ts'
import { heuristicParse } from './src/lib/fallbackParse.ts'
import { normalizeDocument, normalizeScope } from './src/lib/scope.ts'
import { DOC_TYPES, STATUSES, TIERS } from './src/types.ts'
import type { ActualItem, Confidence, DocType, EstimateLineItem, Status, Tier } from './src/types.ts'
import type { NextFunction, Request, Response } from 'express'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function resolveActiveAccessKey(): { value: string; gen: string } | null {
  const envKey = getEnvAccessKey()
  if (!envKey) return null
  return { value: envKey, gen: keyGenerationFingerprint(`env:${envKey}`) }
}

function asyncHandler(fn: (req: Request, res: Response, next: NextFunction) => Promise<void>) {
  return (req: Request, res: Response, next: NextFunction) => {
    fn(req, res, next).catch(next)
  }
}

function validateUuidParam(req: Request, res: Response): string | null {
  const raw = req.params.id
  const id = Array.isArray(raw) ? raw[0] : raw
  if (!id || !UUID_RE.test(id)) {
    res.status(400).json({ error: 'Invalid request id format.' })
    return null
  }
  return id
}

function str(v: unknown, maxLen: number): string {
  if (typeof v !== 'string') return ''
  return v.trim().slice(0, maxLen)
}

function strArray(v: unknown, maxItems = 50, maxLen = 500): string[] {
  if (!Array.isArray(v)) return []
  return v
    .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
    .slice(0, maxItems)
    .map((x) => x.trim().slice(0, maxLen))
}

const statusRateLimit = createRateLimitMiddleware({ bucket: 'auth-status', limit: 60, windowMs: 60_000 })
const authRateLimit = createRateLimitMiddleware({ bucket: 'auth', limit: 15, windowMs: 5 * 60_000 })
const apiRateLimit = createRateLimitMiddleware({ bucket: 'api-read', limit: 120, windowMs: 60_000 })
const writeRateLimit = createRateLimitMiddleware({ bucket: 'api-write', limit: 30, windowMs: 60_000 })
const llmRateLimit = createRateLimitMiddleware({ bucket: 'ai-parse', limit: 10, windowMs: 5 * 60_000 })

const requireAccessKey = asyncHandler(async (req, res, next) => {
  const active = resolveActiveAccessKey()
  if (!active) {
    res.status(401).json({ error: 'Access key is not configured on the server.' })
    return
  }
  const payload = verifySessionToken(req.headers.authorization, active.gen)
  if (!payload) {
    res.status(401).json({ error: 'Access key required or session expired. Please enter your access key.' })
    return
  }
  next()
})

async function createApp() {
  const app = express()
  app.set('trust proxy', 1)
  app.disable('x-powered-by')

  app.use('/api', (_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('Cache-Control', 'no-store')
    next()
  })

  app.use(express.json({ limit: '256kb' }))

  app.get(
    '/api/auth/status',
    statusRateLimit,
    asyncHandler(async (req, res) => {
      const ip = getClientIp(req)
      const retryAfterSeconds = getIpBlockRemainingSeconds(ip)
      const active = resolveActiveAccessKey()
      const authenticated = Boolean(active && verifySessionToken(req.headers.authorization, active.gen))
      res.json({
        configured: Boolean(active),
        authenticated,
        dbReady: isDbConfigured(),
        llmReady: isLlmConfigured(),
        blocked: retryAfterSeconds > 0,
        retryAfterSeconds,
      })
    }),
  )

  app.post(
    '/api/auth/verify',
    ipBlockMiddleware,
    authRateLimit,
    asyncHandler(async (req, res) => {
      const ip = getClientIp(req)
      const active = resolveActiveAccessKey()
      if (!active) {
        res.status(403).json({ error: 'Access key is not configured on the server.' })
        return
      }
      const candidate = typeof req.body?.accessKey === 'string' ? req.body.accessKey.trim() : ''
      if (!candidate || candidate.length > 128) {
        const fail = recordFailedAuthAttempt(ip)
        res.status(fail.blocked ? 429 : 401).json({
          error: fail.blocked
            ? `Too many failed attempts. Your IP is blocked for ${fail.retryAfterSeconds}s.`
            : `Access key is required (${fail.attemptsLeft} attempts left before temporary IP block).`,
          retryAfterSeconds: fail.retryAfterSeconds,
          blocked: fail.blocked,
        })
        return
      }
      const ok = verifyAccessKey(candidate, active.value)
      if (!ok) {
        const fail = recordFailedAuthAttempt(ip)
        if (fail.blocked) {
          res.setHeader('Retry-After', String(fail.retryAfterSeconds))
        }
        res.status(fail.blocked ? 429 : 401).json({
          error: fail.blocked
            ? `Too many wrong access keys. Your IP is blocked for ${fail.retryAfterSeconds}s.`
            : `Invalid access key (${fail.attemptsLeft} attempts remaining before temporary IP block).`,
          retryAfterSeconds: fail.retryAfterSeconds,
          blocked: fail.blocked,
        })
        return
      }
      clearFailedAuthAttempts(ip)
      const session = issueSessionToken(active.gen)
      res.json({ token: session.token, expiresAt: session.expiresAt })
    }),
  )

  app.post(
    '/api/auth/logout',
    statusRateLimit,
    asyncHandler(async (req, res) => {
      const active = resolveActiveAccessKey()
      if (active) revokeSessionToken(req.headers.authorization, active.gen)
      res.json({ ok: true })
    }),
  )

  // All DB and LLM endpoints require IP check, rate limiting, and a valid Access Key session
  app.use('/api', ipBlockMiddleware, requireAccessKey, apiRateLimit)

  app.get(
    '/api/requests',
    dbOverloadGuard,
    asyncHandler(async (_req, res) => {
      const rows = await listRequests()
      res.json(rows)
    }),
  )

  app.get(
    '/api/requests/:id',
    dbOverloadGuard,
    asyncHandler(async (req, res) => {
      const id = validateUuidParam(req, res)
      if (!id) return
      const detail = await getRequest(id)
      if (!detail) {
        res.status(404).json({ error: 'Request not found.' })
        return
      }
      res.json(detail)
    }),
  )

  app.post(
    '/api/requests',
    writeRateLimit,
    dbOverloadGuard,
    asyncHandler(async (req, res) => {
      const b = (req.body ?? {}) as Record<string, unknown>
      const client_name = str(b.client_name, 160) || 'Unknown client'
      const title = str(b.title, 240) || 'New digitization request'
      const raw_text = str(b.raw_text, 40_000)
      const summary = str(b.summary, 2000)
      const docsRaw = Array.isArray(b.documents) ? b.documents.slice(0, 100) : []
      if (docsRaw.length === 0) {
        res.status(400).json({ error: 'At least one scoped document is required.' })
        return
      }
      const documents = docsRaw.map(normalizeDocument)
      const missingRaw = Array.isArray(b.missing_info) ? b.missing_info.slice(0, 50) : []
      const missing_info = missingRaw.map((m) => {
        const mi = (m ?? {}) as Record<string, unknown>
        return {
          question: str(mi.question, 500) || 'Please clarify the scope.',
          why_it_matters: str(mi.why_it_matters, 500),
          blocking: Boolean(mi.blocking),
        }
      })
      const week = typeof b.week === 'number' && Number.isInteger(b.week) && b.week >= 0 && b.week <= 1000 ? b.week : null
      const row = await createRequest({
        client_name,
        title,
        raw_text,
        summary,
        assumptions: strArray(b.assumptions),
        risks: strArray(b.risks),
        documents,
        missing_info,
        week,
      })
      res.status(201).json(row)
    }),
  )

  app.put(
    '/api/requests/:id/documents',
    writeRateLimit,
    dbOverloadGuard,
    asyncHandler(async (req, res) => {
      const id = validateUuidParam(req, res)
      if (!id) return
      const existing = await getRequest(id)
      if (!existing) {
        res.status(404).json({ error: 'Request not found.' })
        return
      }
      const rawDocs = Array.isArray(req.body?.documents) ? req.body.documents.slice(0, 100) : null
      if (!rawDocs) {
        res.status(400).json({ error: 'documents array is required.' })
        return
      }
      const docs = rawDocs.map(normalizeDocument)
      await replaceDocuments(id, docs)
      if (existing.request.status === 'new') {
        await setRequestStatus(id, 'scoped')
      }
      res.json({ ok: true })
    }),
  )

  app.patch(
    '/api/requests/:id/status',
    writeRateLimit,
    dbOverloadGuard,
    asyncHandler(async (req, res) => {
      const id = validateUuidParam(req, res)
      if (!id) return
      const status = typeof req.body?.status === 'string' ? req.body.status : ''
      if (!(STATUSES as readonly string[]).includes(status)) {
        res.status(400).json({ error: 'Invalid status value.' })
        return
      }
      const existing = await getRequest(id)
      if (!existing) {
        res.status(404).json({ error: 'Request not found.' })
        return
      }
      await setRequestStatus(id, status as Status)
      res.json({ ok: true })
    }),
  )

  app.post(
    '/api/requests/:id/estimates',
    writeRateLimit,
    dbOverloadGuard,
    asyncHandler(async (req, res) => {
      const id = validateUuidParam(req, res)
      if (!id) return
      const existing = await getRequest(id)
      if (!existing) {
        res.status(404).json({ error: 'Request not found.' })
        return
      }
      const b = (req.body ?? {}) as Record<string, unknown>
      const rubric_version = str(b.rubric_version, 40) || 'v1'
      const calibrated = Boolean(b.calibrated)
      const confidence: Confidence =
        b.confidence === 'high' || b.confidence === 'medium' || b.confidence === 'low' ? b.confidence : 'medium'
      const total_hours = typeof b.total_hours === 'number' && Number.isFinite(b.total_hours) && b.total_hours >= 0 ? b.total_hours : 0
      const rawLines = Array.isArray(b.line_items) ? b.line_items.slice(0, 100) : []
      const line_items: EstimateLineItem[] = rawLines.map((li) => {
        const x = (li ?? {}) as Record<string, unknown>
        const doc_type: DocType = (DOC_TYPES as readonly string[]).includes(String(x.doc_type))
          ? (x.doc_type as DocType)
          : 'other'
        const tier: Tier = (TIERS as readonly string[]).includes(String(x.tier)) ? (x.tier as Tier) : 'standard'
        return {
          document_name: str(x.document_name, 200) || 'Document',
          doc_type,
          tier,
          naive_hours: typeof x.naive_hours === 'number' && Number.isFinite(x.naive_hours) && x.naive_hours >= 0 ? x.naive_hours : 0,
          calibrated_hours:
            typeof x.calibrated_hours === 'number' && Number.isFinite(x.calibrated_hours) && x.calibrated_hours >= 0 ? x.calibrated_hours : 0,
          breakdown: strArray(x.breakdown, 20, 300),
        }
      })
      const factor_snapshot: Record<string, number> = {}
      if (b.factor_snapshot && typeof b.factor_snapshot === 'object' && !Array.isArray(b.factor_snapshot)) {
        for (const [k, v] of Object.entries(b.factor_snapshot as Record<string, unknown>)) {
          if ((DOC_TYPES as readonly string[]).includes(k) && typeof v === 'number' && Number.isFinite(v) && v > 0 && v < 20) {
            factor_snapshot[k] = v
          }
        }
      }
      const row = await addEstimate(id, {
        rubric_version,
        calibrated,
        factor_snapshot,
        line_items,
        total_hours,
        confidence,
      })
      res.status(201).json(row)
    }),
  )

  app.post(
    '/api/requests/:id/actuals',
    writeRateLimit,
    dbOverloadGuard,
    asyncHandler(async (req, res) => {
      const id = validateUuidParam(req, res)
      if (!id) return
      const existing = await getRequest(id)
      if (!existing) {
        res.status(404).json({ error: 'Request not found.' })
        return
      }
      const rawItems = Array.isArray(req.body?.items) ? req.body.items.slice(0, 100) : null
      if (!rawItems || rawItems.length === 0) {
        res.status(400).json({ error: 'items array is required.' })
        return
      }
      const items: ActualItem[] = rawItems.map((it: unknown) => {
        const x = (it ?? {}) as Record<string, unknown>
        const doc_type: DocType = (DOC_TYPES as readonly string[]).includes(String(x.doc_type))
          ? (x.doc_type as DocType)
          : 'other'
        const hours = typeof x.hours === 'number' && Number.isFinite(x.hours) && x.hours >= 0 && x.hours <= 10_000 ? x.hours : 0
        return {
          document_name: str(x.document_name, 200) || 'Document',
          doc_type,
          hours,
        }
      })
      const notes = str(req.body?.notes, 1000)
      const row = await addActual(id, items, notes)
      res.status(201).json(row)
    }),
  )

  app.get(
    '/api/estimates',
    dbOverloadGuard,
    asyncHandler(async (_req, res) => {
      const rows = await listEstimates()
      res.json(rows)
    }),
  )

  app.get(
    '/api/actuals',
    dbOverloadGuard,
    asyncHandler(async (_req, res) => {
      const rows = await listActuals()
      res.json(rows)
    }),
  )

  app.post(
    '/api/intake/parse',
    llmRateLimit,
    asyncHandler(async (req, res) => {
      const ip = getClientIp(req)
      const rawText = typeof req.body?.rawText === 'string' ? req.body.rawText.trim() : ''
      if (!rawText) {
        res.status(400).json({ error: 'Paste the client email first.' })
        return
      }
      if (rawText.length > 30_000) {
        res.status(400).json({ error: 'Email text is too long (max 30,000 characters).' })
        return
      }
      if (!isLlmConfigured()) {
        res.json({
          scope: normalizeScope(heuristicParse(rawText)),
          parser: 'heuristic',
          warning: 'LLM key not configured on server — used the heuristic fallback.',
        })
        return
      }
      const slot = acquireLlmSlot(ip)
      if (!slot.ok) {
        res.status(slot.status).json({ error: slot.error })
        return
      }
      try {
        const scope = await parseIntakeWithLlm(rawText)
        res.json({ scope, parser: 'ai' })
      } catch (e) {
        const scope = normalizeScope(heuristicParse(rawText))
        res.json({
          scope,
          parser: 'heuristic',
          warning: `AI parse failed — used the heuristic fallback instead. (${(e as Error).message})`,
        })
      } finally {
        slot.release()
      }
    }),
  )

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' })
  })

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err && typeof err === 'object' && 'type' in err && (err as { type?: string }).type === 'entity.parse.failed') {
      res.status(400).json({ error: 'Invalid JSON request body.' })
      return
    }
    const message = err instanceof Error ? err.message : 'Internal server error'
    res.status(500).json({ error: message })
  })

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite')
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    })
    app.use(vite.middlewares)
  } else {
    const distDir = path.resolve(__dirname, 'dist')
    app.use(express.static(distDir))
    app.get('*', (_req, res) => {
      const indexHtml = path.join(distDir, 'index.html')
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml)
      } else {
        res.status(404).send('Build output not found. Run npm run build first.')
      }
    })
  }

  return app
}

const port = Number(process.env.PORT) || 3000
createApp().then((app) => {
  app.listen(port, '0.0.0.0', () => {
    console.log(`The Estimator server listening on http://0.0.0.0:${port}`)
  })
})
