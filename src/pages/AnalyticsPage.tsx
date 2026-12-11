import { useEffect, useState } from 'react'
import { CartesianGrid, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis, ZAxis } from 'recharts'
import { ErrorBox, Section, Spinner, fmtPct } from '../components/ui'
import { isDbConfigured } from '../lib/db'
import { loadAnalytics, type AnalyticsData } from '../lib/analytics'
import { DOC_TYPE_LABELS } from '../types'

export default function AnalyticsPage() {
  const [data, setData] = useState<AnalyticsData | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!isDbConfigured()) return
    loadAnalytics()
      .then(setData)
      .catch((e) => setError((e as Error).message))
  }, [])

  if (!isDbConfigured()) {
    return <ErrorBox message="Database not configured — set DATABASE_URL in your server .env or Secrets." />
  }
  if (error) return <ErrorBox message={error} />
  if (!data) return <Spinner />

  const scatterNaive = data.scatter.map((s) => ({ x: s.naive, y: s.actual, z: s.week, client: s.client }))
  const scatterCalibrated = data.scatter.map((s) => ({ x: s.calibrated, y: s.actual, z: s.week, client: s.client }))
  const maxAxis = Math.max(1, ...data.scatter.flatMap((s) => [s.naive, s.calibrated, s.actual])) * 1.1

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-semibold">Analytics — the estimator learning loop</h1>

      <Section title="Weekly estimate error (MAPE, walk-forward)">
        <p className="mb-3 text-sm text-slate-600">
          Red = naive rubric estimates. Green = estimates with calibration factors learned from completed work up to that week (no future
          data leaks into past weeks). The gap between the two lines is the estimator getting better over time.
        </p>
        {data.weeklyMape.length === 0 ? (
          <p className="text-sm text-slate-500">No completed jobs yet.</p>
        ) : (
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={data.weeklyMape} margin={{ top: 8, right: 16, bottom: 8, left: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="week" tick={{ fontSize: 12 }} label={{ value: 'Week', position: 'insideBottom', offset: -4, fontSize: 12 }} />
                <YAxis tick={{ fontSize: 12 }} unit="%" />
                <Tooltip formatter={(v) => `${v}%`} labelFormatter={(l) => `Week ${l}`} />
                <Legend />
                <Line type="monotone" dataKey="naivePct" name="Naive" stroke="#f43f5e" strokeWidth={2} dot />
                <Line type="monotone" dataKey="calibratedPct" name="Calibrated" stroke="#10b981" strokeWidth={2} dot />
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}
      </Section>

      <Section title="Estimated vs actual hours (each point = one completed request)">
        <div className="h-72">
          <ResponsiveContainer width="100%" height="100%">
            <ScatterChart margin={{ top: 8, right: 16, bottom: 8, left: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis type="number" dataKey="x" name="Estimated" unit="h" tick={{ fontSize: 12 }} />
              <YAxis type="number" dataKey="y" name="Actual" unit="h" tick={{ fontSize: 12 }} />
              <ZAxis type="number" dataKey="z" range={[60, 60]} />
              <Tooltip
                formatter={(value) => `${String(value)}h`}
                labelFormatter={() => ''}
                content={({ payload }) => {
                  const p = payload?.[0]?.payload as { x: number; y: number; client: string } | undefined
                  if (!p) return null
                  return (
                    <div className="rounded-md border border-slate-200 bg-white p-2 text-xs shadow">
                      <div className="font-medium">{p.client}</div>
                      <div>estimated {p.x}h vs actual {p.y}h</div>
                    </div>
                  )
                }}
              />
              <Legend />
              <ReferenceLine segment={[{ x: 0, y: 0 }, { x: maxAxis, y: maxAxis }]} stroke="#94a3b8" strokeDasharray="4 4" label={{ value: 'perfect estimate', fontSize: 11, position: 'insideBottomRight' }} />
              <Scatter name="Naive estimate" data={scatterNaive} fill="#f43f5e" />
              <Scatter name="Calibrated estimate" data={scatterCalibrated} fill="#10b981" />
            </ScatterChart>
          </ResponsiveContainer>
        </div>
        <p className="mt-2 text-xs text-slate-500">Points closer to the dashed diagonal line are more accurate. Calibrated points should hug the line tighter than naive ones.</p>
      </Section>

      <Section title="Calibration factors (learned from actuals)">
        {data.factorRows.length === 0 ? (
          <p className="text-sm text-slate-500">No factors learned yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
                  <th className="py-2 pr-3">Document type</th>
                  <th className="py-2 pr-3 text-right">Factor</th>
                  <th className="py-2 pr-3 text-right">Jobs</th>
                  <th className="py-2 pr-3">Meaning</th>
                </tr>
              </thead>
              <tbody>
                {data.factorRows.map((f) => (
                  <tr key={f.doc_type} className="border-b border-slate-100">
                    <td className="py-2 pr-3 font-medium text-slate-800">{DOC_TYPE_LABELS[f.doc_type]}</td>
                    <td className={`py-2 pr-3 text-right font-semibold ${f.factor > 1.05 ? 'text-amber-600' : f.factor < 0.95 ? 'text-sky-600' : 'text-slate-700'}`}>
                      ×{f.factor.toFixed(2)}
                    </td>
                    <td className="py-2 pr-3 text-right text-slate-600">{f.samples}</td>
                    <td className="py-2 pr-3 text-xs text-slate-500">
                      {f.factor > 1.05
                        ? 'takes longer than the rubric assumes — estimates were under'
                        : f.factor < 0.95
                          ? 'takes less time than the rubric assumes — estimates were over'
                          : 'close to the rubric assumption'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="mt-2 text-xs text-slate-500">
          Every new estimate multiplies the naive rubric hours by these factors (EWMA α=0.35), so the tool keeps improving as actuals come in.
        </p>
      </Section>

      <Section title="Summary">
        <p className="text-sm text-slate-600">
          Over {data.overall.completed} completed requests, naive estimates miss by <span className="font-semibold text-rose-600">{fmtPct(data.overall.naivePct)}</span> on
          average, while calibrated estimates miss by <span className="font-semibold text-emerald-600">{fmtPct(data.overall.calibratedPct)}</span> — the estimator
          demonstrably gets better over time.
        </p>
      </Section>
    </div>
  )
}
