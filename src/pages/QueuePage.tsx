import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ErrorBox, Section, Spinner, StatusBadge, fmtDate, fmtHours, num } from '../components/ui'
import { listActuals, listEstimates, listRequests } from '../lib/db'
import { STATUSES } from '../types'
import type { ActualRow, EstimateRow, RequestRow, Status } from '../types'

interface QueueRow {
  request: RequestRow
  estimate: EstimateRow | null
  actual: ActualRow | null
}

export default function QueuePage() {
  const nav = useNavigate()
  const [rows, setRows] = useState<QueueRow[] | null>(null)
  const [filter, setFilter] = useState<Status | 'all'>('all')
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    setError('')
    try {
      const [requests, estimates, actuals] = await Promise.all([listRequests(), listEstimates(), listActuals()])
      const latestEst = new Map<string, EstimateRow>()
      for (const e of estimates) {
        const cur = latestEst.get(e.request_id)
        if (!cur || e.version > cur.version) latestEst.set(e.request_id, e)
      }
      const latestAct = new Map<string, ActualRow>()
      for (const a of actuals) {
        const cur = latestAct.get(a.request_id)
        if (!cur || new Date(a.completed_at) >= new Date(cur.completed_at)) latestAct.set(a.request_id, a)
      }
      setRows(requests.map((r) => ({ request: r, estimate: latestEst.get(r.id) ?? null, actual: latestAct.get(r.id) ?? null })))
    } catch (e) {
      setError((e as Error).message)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const visible = (rows ?? []).filter((r) => filter === 'all' || r.request.status === filter)

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Request queue</h1>
        <button type="button" className="rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-600 hover:bg-slate-50" onClick={() => void load()}>
          Refresh
        </button>
      </div>

      {error ? <ErrorBox message={error} /> : null}

      <div className="flex flex-wrap gap-1.5">
        {(['all', ...STATUSES] as Array<Status | 'all'>).map((s) => (
          <button
            key={s}
            type="button"
            className={`rounded-full px-3 py-1 text-xs font-medium ${filter === s ? 'bg-slate-900 text-white' : 'border border-slate-300 text-slate-600 hover:bg-slate-50'}`}
            onClick={() => setFilter(s)}
          >
            {s === 'all' ? 'All' : s.replace('_', ' ')}
          </button>
        ))}
      </div>

      {rows === null && !error ? (
        <Spinner />
      ) : (
        <Section title={`${visible.length} request${visible.length === 1 ? '' : 's'}`}>
          {visible.length === 0 ? (
            <p className="text-sm text-slate-500">No requests match this filter. Try the New intake page to create one.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
                    <th className="py-2 pr-3">Received</th>
                    <th className="py-2 pr-3">Client</th>
                    <th className="py-2 pr-3">Title</th>
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2 pr-3 text-right">Estimate</th>
                    <th className="py-2 pr-3 text-right">Actual</th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map(({ request, estimate, actual }) => (
                    <tr
                      key={request.id}
                      className="cursor-pointer border-b border-slate-100 hover:bg-slate-50"
                      onClick={() => nav(`/requests/${request.id}`)}
                    >
                      <td className="py-2 pr-3 text-slate-500">{fmtDate(request.received_at)}</td>
                      <td className="py-2 pr-3 font-medium text-slate-800">{request.client_name}</td>
                      <td className="py-2 pr-3 text-slate-600">{request.title}</td>
                      <td className="py-2 pr-3">
                        <StatusBadge status={request.status} />
                      </td>
                      <td className="py-2 pr-3 text-right text-slate-700">{estimate ? fmtHours(num(estimate.total_hours)) : '—'}</td>
                      <td className="py-2 pr-3 text-right text-slate-700">{actual ? fmtHours(num(actual.total_hours)) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Section>
      )}
    </div>
  )
}
