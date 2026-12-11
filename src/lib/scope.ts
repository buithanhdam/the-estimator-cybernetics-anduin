import { DOC_TYPES, FEATURES, TIERS } from '../types.ts'
import type { Feature, MissingItem, ParsedScope, ScopeDocument } from '../types.ts'

function oneOf<T extends string>(list: readonly T[], value: unknown, fallback: T): T {
  return typeof value === 'string' && (list as readonly string[]).includes(value) ? (value as T) : fallback
}

const isFeature = (v: unknown): v is Feature => typeof v === 'string' && (FEATURES as readonly string[]).includes(v)

function intOrNull(value: unknown): number | null {
  const n = typeof value === 'number' ? value : typeof value === 'string' ? Number.parseFloat(value) : Number.NaN
  return Number.isFinite(n) && n > 0 ? Math.round(n) : null
}

export function normalizeDocument(raw: unknown): ScopeDocument {
  const r = (raw ?? {}) as Record<string, unknown>
  const features = Array.isArray(r.features) ? r.features.filter(isFeature) : []
  return {
    name: typeof r.name === 'string' && r.name.trim() ? r.name.trim() : 'Untitled document',
    doc_type: oneOf(DOC_TYPES, r.doc_type, 'other'),
    page_count: intOrNull(r.page_count),
    field_count: intOrNull(r.field_count),
    tier: oneOf(TIERS, r.tier, 'standard'),
    features,
    notes: typeof r.notes === 'string' ? r.notes : '',
  }
}

export function normalizeScope(raw: unknown): ParsedScope {
  const r = (raw ?? {}) as Record<string, unknown>
  const documents = Array.isArray(r.documents) ? r.documents.map(normalizeDocument) : []
  const missing_info: MissingItem[] = Array.isArray(r.missing_info)
    ? r.missing_info.map((m) => {
        const mi = (m ?? {}) as Record<string, unknown>
        return {
          question: typeof mi.question === 'string' && mi.question.trim() ? mi.question.trim() : 'Please clarify the scope.',
          why_it_matters: typeof mi.why_it_matters === 'string' ? mi.why_it_matters : '',
          blocking: Boolean(mi.blocking),
        }
      })
    : []
  const strList = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.trim().length > 0) : [])
  return {
    client: typeof r.client === 'string' && r.client.trim() ? r.client.trim() : undefined,
    title: typeof r.title === 'string' && r.title.trim() ? r.title.trim() : undefined,
    summary: typeof r.summary === 'string' ? r.summary : '',
    documents,
    missing_info,
    assumptions: strList(r.assumptions),
    risks: strList(r.risks),
  }
}
