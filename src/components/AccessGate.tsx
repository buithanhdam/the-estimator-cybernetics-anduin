import { useEffect, useState } from 'react'
import { ApiError, verifyAccessKey } from '../lib/auth'
import { ErrorBox } from './ui'

interface AccessGateProps {
  configured: boolean
  initialBlocked: boolean
  initialRetryAfter: number
  onAuthenticated: () => void
}

export default function AccessGate({
  configured,
  initialBlocked,
  initialRetryAfter,
  onAuthenticated,
}: AccessGateProps) {
  const [accessKey, setAccessKey] = useState('')
  const [showKey, setShowKey] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [cooldown, setCooldown] = useState(initialBlocked ? initialRetryAfter : 0)

  useEffect(() => {
    if (cooldown <= 0) return
    const timer = setInterval(() => {
      setCooldown((prev) => (prev <= 1 ? 0 : prev - 1))
    }, 1000)
    return () => clearInterval(timer)
  }, [cooldown])

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!configured || cooldown > 0 || busy) return
    setError('')
    const trimmed = accessKey.trim()
    if (!trimmed) {
      setError('Please enter your access key.')
      return
    }

    setBusy(true)
    try {
      await verifyAccessKey(trimmed)
      setAccessKey('')
      onAuthenticated()
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message)
        if (err.status === 429 && err.retryAfterSeconds) {
          setCooldown(err.retryAfterSeconds)
        }
      } else {
        setError((err as Error).message || 'Verification failed.')
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 text-slate-900">
      <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="mb-5 border-b border-slate-100 pb-4">
          <div className="text-lg font-semibold tracking-tight text-slate-900">The Estimator</div>
          <p className="mt-1 text-xs text-slate-500">
            Intake scoping for document digitization — access protected
          </p>
        </div>

        <h1 className="text-base font-semibold text-slate-900">Enter Access Key</h1>
        <p className="mt-1 text-sm text-slate-600">
          Enter the workspace access key provided by the owner to unlock the application.
        </p>

        {!configured ? (
          <div className="mt-4">
            <ErrorBox message="Access is locked: ACCESS_KEY has not been configured by the owner in .env or server Secrets." />
          </div>
        ) : null}

        <form onSubmit={submit} className="mt-4 space-y-3">
          <div>
            <label className="block text-xs font-medium uppercase tracking-wide text-slate-500">
              Access key
            </label>
            <div className="mt-1 flex gap-2">
              <input
                type={showKey ? 'text' : 'password'}
                autoComplete="current-password"
                value={accessKey}
                onChange={(e) => setAccessKey(e.target.value)}
                disabled={!configured || busy || cooldown > 0}
                placeholder="Enter access key…"
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-sky-500 focus:outline-none focus:ring-1 focus:ring-sky-500 disabled:bg-slate-100"
              />
              <button
                type="button"
                onClick={() => setShowKey((v) => !v)}
                disabled={!configured}
                className="rounded-md border border-slate-300 px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-50"
              >
                {showKey ? 'Hide' : 'Show'}
              </button>
            </div>
          </div>

          {cooldown > 0 ? (
            <ErrorBox message={`Access temporarily blocked due to repeated failed or rapid attempts. Retry in ${cooldown}s.`} />
          ) : error ? (
            <ErrorBox message={error} />
          ) : null}

          <button
            type="submit"
            disabled={!configured || busy || cooldown > 0}
            className="w-full rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
          >
            {cooldown > 0 ? `Locked (${cooldown}s)` : busy ? 'Verifying…' : 'Unlock workspace'}
          </button>
        </form>

        <p className="mt-4 text-xs text-slate-400">
          Protected by server-side access key verification, per-IP spam blocking, and API rate limiting.
        </p>
      </div>
    </div>
  )
}
