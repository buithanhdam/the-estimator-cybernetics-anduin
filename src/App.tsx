<<<<<<< HEAD
import { Suspense, lazy } from 'react'
import { NavLink, Route, Routes } from 'react-router-dom'
import { Spinner } from './components/ui'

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
  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div>
            <div className="text-lg font-semibold tracking-tight">The Estimator</div>
            <div className="text-xs text-slate-500">Intake scoping for document digitization — faster, more consistent, accurate over time</div>
          </div>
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
=======
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export default function App() {
  return <div></div>;
>>>>>>> aistudio/main
}
