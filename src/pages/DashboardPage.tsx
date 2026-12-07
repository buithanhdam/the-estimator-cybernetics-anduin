import { isDbConfigured } from '../lib/db'

export default function DashboardPage() {
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Dashboard</h1>
      <div className="rounded-lg border border-slate-200 bg-white p-4 text-sm text-slate-600">
        Setup check — database configured: <span className="font-medium">{String(isDbConfigured())}</span>.
        Full dashboard (queue stats + accuracy trend) is built on days 4–7.
      </div>
    </div>
  )
}
