import type { Confidence, DocType, EstimateLineItem, Feature, ScopeDocument, Tier } from '../types'

export const RUBRIC_VERSION = '1.0.0'

export const DOC_EFFORT: Record<DocType, { base: number; per_page: number; per_field: number }> = {
  subscription_agreement: { base: 2.0, per_page: 0.08, per_field: 0.05 },
  lpa: { base: 3.0, per_page: 0.06, per_field: 0.03 },
  side_letter: { base: 1.0, per_page: 0.1, per_field: 0.06 },
  capital_call_notice: { base: 0.5, per_page: 0.08, per_field: 0.04 },
  aml_kyc_form: { base: 0.8, per_page: 0.05, per_field: 0.03 },
  other: { base: 1.0, per_page: 0.06, per_field: 0.04 },
}

export const TIER_MULTIPLIER: Record<Tier, number> = {
  simple: 0.7,
  standard: 1.0,
  complex: 1.5,
  very_complex: 2.2,
}

export const FEATURE_ADDON: Record<Feature, number> = {
  tables: 0.5,
  conditional_logic: 0.8,
  multi_jurisdiction: 0.6,
  wet_signature: 0.4,
  calculations: 0.5,
  non_english: 0.7,
}

export const DEFAULT_PAGES = 15
export const DEFAULT_FIELDS = 40

export const round2 = (n: number) => Math.round(n * 100) / 100

export interface DocumentEstimate {
  naive_hours: number
  calibrated_hours: number
  breakdown: string[]
}

export function estimateDocument(doc: ScopeDocument, calibrationFactor = 1): DocumentEstimate {
  const p = DOC_EFFORT[doc.doc_type]
  const pages = doc.page_count ?? DEFAULT_PAGES
  const fields = doc.field_count ?? DEFAULT_FIELDS
  const base = p.base + pages * p.per_page + fields * p.per_field
  const tiered = base * TIER_MULTIPLIER[doc.tier]
  const addons = doc.features.reduce((sum, f) => sum + (FEATURE_ADDON[f] ?? 0), 0)
  const naive = tiered + addons
  const breakdown = [
    `${doc.doc_type}: ${p.base} + ${pages}p×${p.per_page} + ${fields}f×${p.per_field} = ${round2(base)}h`,
    `× ${doc.tier} (${TIER_MULTIPLIER[doc.tier]}) = ${round2(tiered)}h`,
    ...(addons > 0 ? [`+ features (${doc.features.join(', ')}) = ${round2(addons)}h`] : []),
    ...(calibrationFactor !== 1
      ? [`× calibration ${calibrationFactor.toFixed(3)} → ${round2(naive * calibrationFactor)}h`]
      : []),
  ]
  return { naive_hours: round2(naive), calibrated_hours: round2(naive * calibrationFactor), breakdown }
}

export interface RequestEstimate {
  line_items: EstimateLineItem[]
  naive_total: number
  calibrated_total: number
  confidence: Confidence
}

export function estimateRequest(docs: ScopeDocument[], factors: Record<string, number> = {}): RequestEstimate {
  const line_items = docs.map((doc) => {
    const factor = factors[doc.doc_type] ?? 1
    const r = estimateDocument(doc, factor)
    return {
      document_name: doc.name,
      doc_type: doc.doc_type,
      tier: doc.tier,
      naive_hours: r.naive_hours,
      calibrated_hours: r.calibrated_hours,
      breakdown: r.breakdown,
    }
  })
  const naive_total = round2(line_items.reduce((s, i) => s + i.naive_hours, 0))
  const calibrated_total = round2(line_items.reduce((s, i) => s + i.calibrated_hours, 0))
  return { line_items, naive_total, calibrated_total, confidence: computeConfidence(docs) }
}

export function computeConfidence(docs: ScopeDocument[]): Confidence {
  if (docs.length === 0) return 'low'
  const complete = docs.filter((d) => d.page_count != null && d.field_count != null).length
  if (complete === docs.length) return 'high'
  if (complete > 0) return 'medium'
  return 'low'
}
