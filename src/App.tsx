import { Suspense, lazy, useCallback, useEffect, useState } from 'react'
import { NavLink, Route, Routes } from 'react-router-dom'
import AccessGate from './components/AccessGate'
import { Spinner } from './components/ui'
import { ApiError, fetchAuthStatus, logoutSession, onUnauthorized } from './lib/auth'
import { setServerCapabilities } from './lib/config'

const DashboardPage = lazy(() => import('./pages/DashboardPage'))
const QueuePage = lazy(() => import('./pages/QueuePage'))
const IntakePage = lazy(() => import('./pages/IntakePage'))
const RequestDetailPage = lazy(() => import('./pages/RequestDetailPage'))
const AnalyticsPage = lazy(() => import('./pages/AnalyticsPage'))

const NAV = [
  { to: '/', label: 'Dashboard' },
  { to: '/queue', label: 'Queue' },
  { to: '/intake', label: 'New intake' },
  { to: '/analytics', label: 'Analytics' },
]

export default function App() {
  const [checking, setChecking] = useState(true)
  const [authenticated, setAuthenticated] = useState(false)
  const [configured, setConfigured] = useState(true)
  const [blocked, setBlocked] = useState(false)
  const [retryAfter, setRetryAfter] = useState(0)

  const refreshStatus = useCallback(async () => {
    try {
      const s = await fetchAuthStatus()
      setConfigured(s.configured)
      setAuthenticated(s.authenticated)
      setBlocked(s.blocked)
      setRetryAfter(s.retryAfterSeconds)
      setServerCapabilities({ dbReady: s.dbReady, llmReady: s.llmReady })
    } catch (e) {
      setAuthenticated(false)
      if (e instanceof ApiError && e.status === 429) {
        setBlocked(true)
        setRetryAfter(e.retryAfterSeconds ?? 60)
      }
    } finally {
      setChecking(false)
    }
  }, [])

  useEffect(() => {
    void refreshStatus()
    return onUnauthorized(() => {
      setAuthenticated(false)
      void refreshStatus()
    })
  }, [refreshStatus])

  const handleLock = async () => {
    await logoutSession()
    setAuthenticated(false)
    await refreshStatus()
  }

  if (checking) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <Spinner label="Checking access…" />
      </div>
    )
  }

  if (!authenticated) {
    return (
      <AccessGate
        configured={configured}
        initialBlocked={blocked}
        initialRetryAfter={retryAfter}
        onAuthenticated={() => {
          setAuthenticated(true)
          void refreshStatus()
        }}
      />
    )
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div>
            <div className="text-lg font-semibold tracking-tight">The Estimator</div>
            <div className="text-xs text-slate-500">Intake scoping for document digitization — faster, more consistent, accurate over time</div>
          </div>
          <div className="flex items-center gap-2">
            <nav className="flex gap-1">
              {NAV.map((n) => (
                <NavLink
                  key={n.to}
                  to={n.to}
                  end={n.to === '/'}
                  className={({ isActive }) =>
                    `rounded-md px-3 py-1.5 text-sm ${isActive ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'}`
                  }
                >
                  {n.label}
                </NavLink>
              ))}
            </nav>
            <button
              type="button"
              onClick={handleLock}
              className="rounded-md border border-slate-300 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
            >
              Lock
            </button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-6">
        <Routes>
          <Route path="/" element={<Suspense fallback={<Spinner />}><DashboardPage /></Suspense>} />
          <Route path="/queue" element={<Suspense fallback={<Spinner />}><QueuePage /></Suspense>} />
          <Route path="/intake" element={<Suspense fallback={<Spinner />}><IntakePage /></Suspense>} />
          <Route path="/requests/:id" element={<Suspense fallback={<Spinner />}><RequestDetailPage /></Suspense>} />
          <Route path="/analytics" element={<Suspense fallback={<Spinner />}><AnalyticsPage /></Suspense>} />
        </Routes>
      </main>
    </div>
  )
}
