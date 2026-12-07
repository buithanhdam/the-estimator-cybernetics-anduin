export default function IntakePage() {
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">New intake</h1>
      <div className="rounded-lg border border-slate-200 bg-white p-4 text-sm text-slate-600">
        Paste client email → AI parses scope (documents, missing info, assumptions, risks) → review & estimate.
        Built on days 4–5 with lib/llm.ts (GLM) and lib/fallbackParse.ts.
      </div>
    </div>
  )
}
