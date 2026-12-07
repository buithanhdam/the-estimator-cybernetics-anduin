import { useParams } from 'react-router-dom'

export default function RequestDetailPage() {
  const { id } = useParams()
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Request detail</h1>
      <div className="rounded-lg border border-slate-200 bg-white p-4 text-sm text-slate-600">
        Scope review, estimate breakdown (rubric line items), missing-info questions, actual-hours entry.
        Request: <span className="font-mono">{id}</span>. Built on days 4–7.
      </div>
    </div>
  )
}
