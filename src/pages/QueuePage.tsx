export default function QueuePage() {
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Request queue</h1>
      <div className="rounded-lg border border-slate-200 bg-white p-4 text-sm text-slate-600">
        Queue list (statuses: new → scoped → estimated → in_progress → completed) is built on days 4–7.
      </div>
    </div>
  )
}
