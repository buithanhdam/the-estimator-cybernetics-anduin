let memoryToken = ''
const unauthorizedListeners = new Set<() => void>()

export interface AuthStatusResponse {
  configured: boolean
  authenticated: boolean
  dbReady: boolean
  llmReady: boolean
  blocked: boolean
  retryAfterSeconds: number
}

export class ApiError extends Error {
  status: number
  retryAfterSeconds?: number
  blocked?: boolean

  constructor(message: string, status: number, extra?: { retryAfterSeconds?: number; blocked?: boolean }) {
    super(message)
    this.status = status
    this.retryAfterSeconds = extra?.retryAfterSeconds
    this.blocked = extra?.blocked
  }
}

export function getAuthToken(): string {
  return memoryToken
}

export function setAuthToken(token: string) {
  memoryToken = token
}

export function clearAuthToken() {
  memoryToken = ''
}

export function onUnauthorized(listener: () => void): () => void {
  unauthorizedListeners.add(listener)
  return () => unauthorizedListeners.delete(listener)
}

function notifyUnauthorized() {
  memoryToken = ''
  for (const fn of unauthorizedListeners) fn()
}

export async function apiFetch<T>(url: string, init: RequestInit = {}, options?: { skipAuthRedirect?: boolean }): Promise<T> {
  const headers = new Headers(init.headers)
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }
  if (memoryToken) {
    headers.set('Authorization', `Bearer ${memoryToken}`)
  }

  const res = await fetch(url, { ...init, headers })
  const text = await res.text()
  let parsed: unknown = null
  try {
    parsed = text ? JSON.parse(text) : null
  } catch {
    parsed = null
  }

  if (!res.ok) {
    const body = (parsed ?? {}) as { error?: string; retryAfterSeconds?: number; blocked?: boolean }
    if (res.status === 401 && !options?.skipAuthRedirect) {
      notifyUnauthorized()
    }
    throw new ApiError(body.error || `Request failed (${res.status})`, res.status, {
      retryAfterSeconds: body.retryAfterSeconds,
      blocked: body.blocked,
    })
  }

  return parsed as T
}

export async function fetchAuthStatus(): Promise<AuthStatusResponse> {
  return apiFetch<AuthStatusResponse>('/api/auth/status', {}, { skipAuthRedirect: true })
}

export async function verifyAccessKey(accessKey: string): Promise<{ token: string; expiresAt: number }> {
  const res = await apiFetch<{ token: string; expiresAt: number }>(
    '/api/auth/verify',
    { method: 'POST', body: JSON.stringify({ accessKey }) },
    { skipAuthRedirect: true },
  )
  setAuthToken(res.token)
  return res
}

export async function logoutSession(): Promise<void> {
  try {
    await apiFetch('/api/auth/logout', { method: 'POST' }, { skipAuthRedirect: true })
  } catch {
    // Always clear local memory token even if logout request fails
  } finally {
    clearAuthToken()
  }
}
