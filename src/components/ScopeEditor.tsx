import { DOC_TYPES, DOC_TYPE_LABELS, FEATURES, FEATURE_LABELS, TIERS } from '../types'
import type { DocType, Feature, ScopeDocument, Tier } from '../types'

const inputCls =
  'w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm focus:border-sky-500 focus:outline-none focus:ring-1 focus:ring-sky-500'

export default function ScopeEditor({ docs, onChange }: { docs: ScopeDocument[]; onChange: (docs: ScopeDocument[]) => void }) {
  const update = (i: number, patch: Partial<ScopeDocument>) => {
    onChange(docs.map((d, idx) => (idx === i ? { ...d, ...patch } : d)))
  }
  const toggleFeature = (i: number, f: Feature) => {
    const cur = docs[i].features
    update(i, { features: cur.includes(f) ? cur.filter((x) => x !== f) : [...cur, f] })
  }
  return (
    <div className="space-y-3">
      {docs.map((d, i) => (
        <div key={i} className="rounded-md border border-slate-200 p-3">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
            <input
              className={`${inputCls} sm:col-span-5`}
              value={d.name}
              placeholder="Document name"
              onChange={(e) => update(i, { name: e.target.value })}
            />
            <select className={`${inputCls} sm:col-span-3`} value={d.doc_type} onChange={(e) => update(i, { doc_type: e.target.value as DocType })}>
              {DOC_TYPES.map((t) => (
                <option key={t} value={t}>
                  {DOC_TYPE_LABELS[t]}
                </option>
              ))}
            </select>
            <input
              type="number"
              min={0}
              className={`${inputCls} sm:col-span-1`}
              value={d.page_count ?? ''}
              placeholder="Pages"
              onChange={(e) => update(i, { page_count: e.target.value === '' ? null : Number(e.target.value) })}
            />
            <input
              type="number"
              min={0}
              className={`${inputCls} sm:col-span-1`}
              value={d.field_count ?? ''}
              placeholder="Fields"
              onChange={(e) => update(i, { field_count: e.target.value === '' ? null : Number(e.target.value) })}
            />
            <select className={`${inputCls} sm:col-span-2`} value={d.tier} onChange={(e) => update(i, { tier: e.target.value as Tier })}>
              {TIERS.map((t) => (
                <option key={t} value={t}>
                  {t.replace('_', ' ')}
                </option>
              ))}
            </select>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            {FEATURES.map((f) => (
              <label
                key={f}
                className={`cursor-pointer rounded-full border px-2 py-0.5 text-xs ${
                  d.features.includes(f) ? 'border-sky-500 bg-sky-50 text-sky-700' : 'border-slate-200 text-slate-500'
                }`}
              >
                <input type="checkbox" className="hidden" checked={d.features.includes(f)} onChange={() => toggleFeature(i, f)} />
                {FEATURE_LABELS[f]}
              </label>
            ))}
            <button type="button" className="ml-auto text-xs text-rose-600 hover:underline" onClick={() => onChange(docs.filter((_, idx) => idx !== i))}>
              Remove
            </button>
          </div>
        </div>
      ))}
      <button
        type="button"
        className="rounded-md border border-dashed border-slate-300 px-3 py-1.5 text-sm text-slate-600 hover:bg-slate-50"
        onClick={() =>
          onChange([...docs, { name: '', doc_type: 'other', page_count: null, field_count: null, tier: 'standard', features: [] }])
        }
      >
        + Add document
      </button>
    </div>
  )
}
