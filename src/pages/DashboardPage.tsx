import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Badge, ErrorBox, Section, Spinner, StatCard, StatusBadge, fmtDate, fmtPct } from '../components/ui'
import { isDbConfigured } from '../lib/db'
import { isLlmConfigured } from '../lib/llm'
import { loadAnalytics, type AnalyticsData } from '../lib/analytics'

export default function DashboardPage() {
  const [data, setData] = useState<AnalyticsData | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!isDbConfigured()) return
    loadAnalytics()
      .then(setData)
      .catch((e) => setError((e as Error).message))
  }, [])

  const open = data ? data.statusCounts.new + data.statusCounts.scoped + data.statusCounts.estimated + data.statusCounts.in_progress : 0
  const recent = data ? [...data.requests].slice(0, 6) : []

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-semibold">Dashboard</h1>

      {!isDbConfigured() ? (
        <ErrorBox message="Database not configured — set DATABASE_URL in your server .env or Secrets." />
      ) : !isLlmConfigured() ? (
        <ErrorBox message="LLM key not configured — intake parsing will use the heuristic fallback. Set LLM_API_KEY on the server for AI parsing." />
      ) : null}

      {error ? <ErrorBox message={error} /> : null}

      {!data && !error && isDbConfigured() ? <Spinner /> : null}

      {data ? (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard label="Open requests" value={open} hint="new → in progress" />
            <StatCard label="Completed" value={data.statusCounts.completed} hint="with logged actuals" />
            <StatCard label="Naive estimate error" value={fmtPct(data.overall.naivePct)} hint={`MAPE over ${data.overall.completed} completed jobs`} />
            <StatCard
              label="Calibrated error"
              value={fmtPct(data.overall.calibratedPct)}
              hint="after learning factors from actuals"
            />
          </div>

          <Section title="Accuracy over time (weekly MAPE, walk-forward)">
            {data.weeklyMape.length === 0 ? (
              <p className="text-sm text-slate-500">No completed jobs yet — the chart appears once jobs are completed and actuals are logged.</p>
            ) : (
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={data.weeklyMape} margin={{ top: 8, right: 16, bottom: 8, left: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="week" tick={{ fontSize: 12 }} />
                    <YAxis tick={{ fontSize: 12 }} unit="%" />
                    <Tooltip formatter={(v) => `${v}%`} labelFormatter={(l) => `Week ${l}`} />
                    <Line type="monotone" dataKey="naivePct" name="Naive" stroke="#f43f5e" strokeWidth={2} dot />
                    <Line type="monotone" dataKey="calibratedPct" name="Calibrated" stroke="#10b981" strokeWidth={2} dot />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            )}
          </Section>

          <Section
            title="Recent requests"
            actions={
              <Link to="/queue" className="text-xs font-medium text-sky-600 hover:underline">
                View full queue →
              </Link>
            }
          >
            <ul className="divide-y divide-slate-100">
              {recent.map((r) => (
                  <li key={r.id} className="flex items-center justify-between gap-3 py-2">
                    <div>
                      <Link to={`/requests/${r.id}`} className="text-sm font-medium text-slate-800 hover:text-sky-700">
                        {r.client_name} — {r.title}
                      </Link>
                      <div className="text-xs text-slate-500">{fmtDate(r.received_at)}</div>
                    </div>
                    <StatusBadge status={r.status} />
                  </li>
                ))}
            </ul>
          </Section>

          <Section title="Current calibration factors">
            {data.factorRows.length === 0 ? (
              <p className="text-sm text-slate-500">No factors learned yet — they appear after the first completed jobs.</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {data.factorRows.map((f) => (
                  <Badge key={f.doc_type} tone={f.factor > 1.05 ? 'amber' : f.factor < 0.95 ? 'blue' : 'slate'}>
                    {f.doc_type.replace(/_/g, ' ')} ×{f.factor.toFixed(2)} ({f.samples} jobs)
                  </Badge>
                ))}
              </div>
            )}
          </Section>
        </>
      ) : null}
    </div>
  )
}
