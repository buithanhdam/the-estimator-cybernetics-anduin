export default function AnalyticsPage() {
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Analytics — estimate vs actual</h1>
      <div className="rounded-lg border border-slate-200 bg-white p-4 text-sm text-slate-600">
        Weekly MAPE (naive vs calibrated, walk-forward), calibration factor table, estimate-vs-actual scatter.
        Built on days 6–7.
      </div>
    </div>
  )
}
