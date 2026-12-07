import { describe, expect, it } from 'vitest'
import { computeConfidence, estimateDocument, estimateRequest } from '../src/lib/rubric'
import type { ScopeDocument } from '../src/types'

const sub: ScopeDocument = {
  name: 'Sub A',
  doc_type: 'subscription_agreement',
  page_count: 20,
  field_count: 80,
  tier: 'standard',
  features: [],
}

describe('estimateDocument', () => {
  it('matches the worked example: 20p/80f standard subscription agreement = 7.6h', () => {
    expect(estimateDocument(sub).naive_hours).toBe(7.6)
  })

  it('applies the tier multiplier', () => {
    const r = estimateDocument({ ...sub, tier: 'complex' })
    expect(r.naive_hours).toBe(11.4)
  })

  it('adds feature addons', () => {
    const r = estimateDocument({ ...sub, features: ['tables', 'wet_signature'] })
    expect(r.naive_hours).toBe(8.5)
  })

  it('applies the calibration factor to calibrated_hours only', () => {
    const r = estimateDocument(sub, 1.3)
    expect(r.naive_hours).toBe(7.6)
    expect(r.calibrated_hours).toBe(9.88)
  })

  it('falls back to default page/field counts when unknown', () => {
    const r = estimateDocument({ name: 'x', doc_type: 'other', page_count: null, field_count: null, tier: 'standard', features: [] })
    expect(r.naive_hours).toBe(3.5)
  })

  it('records a human-readable breakdown for each step', () => {
    const b = estimateDocument(sub, 1.3).breakdown
    expect(b).toHaveLength(3)
    expect(b[0]).toContain('subscription_agreement')
    expect(b[2]).toContain('calibration')
  })
})

describe('estimateRequest', () => {
  it('sums line items and applies per-type factors', () => {
    const r = estimateRequest([sub, { ...sub, name: 'Sub B' }], { subscription_agreement: 1.3 })
    expect(r.naive_total).toBe(15.2)
    expect(r.calibrated_total).toBe(19.76)
    expect(r.line_items).toHaveLength(2)
  })

  it('computes confidence from count completeness', () => {
    expect(computeConfidence([sub])).toBe('high')
    expect(computeConfidence([sub, { ...sub, page_count: null }])).toBe('medium')
    expect(computeConfidence([{ ...sub, page_count: null, field_count: null }])).toBe('low')
    expect(computeConfidence([])).toBe('low')
  })

  it('is deterministic: same input always yields the same numbers', () => {
    const a = estimateRequest([sub], { subscription_agreement: 1.3 })
    const b = estimateRequest([sub], { subscription_agreement: 1.3 })
    expect(a).toEqual(b)
  })
})
