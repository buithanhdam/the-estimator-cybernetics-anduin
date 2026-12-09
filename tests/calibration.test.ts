import { describe, expect, it } from 'vitest'
import { ALPHA, factorsForWeek, walkForwardFactors, type CalibrationJob } from '../src/lib/calibration'
import type { DocType } from '../src/types'

const job = (week: number, naive: number, actual: number, type: DocType = 'subscription_agreement'): CalibrationJob => ({
  week,
  naive_hours: { [type]: naive },
  actual_hours: { [type]: actual },
})

describe('walkForwardFactors', () => {
  it('blends the first ratio with the 1.0 prior', () => {
    const { current } = walkForwardFactors([job(0, 10, 15)])
    expect(current.subscription_agreement).toBeCloseTo(1 - ALPHA + ALPHA * 1.5)
  })

  it('converges toward a constant ratio', () => {
    const jobs = Array.from({ length: 30 }, (_, i) => job(i, 10, 14))
    const { current } = walkForwardFactors(jobs)
    expect(current.subscription_agreement).toBeGreaterThan(1.35)
    expect(current.subscription_agreement).toBeLessThan(1.41)
  })

  it('never looks ahead: history[week+1] includes only jobs up to that week', () => {
    const { history } = walkForwardFactors([job(0, 10, 15), job(1, 10, 10)])
    expect(history[1].subscription_agreement).toBeCloseTo(1 - ALPHA + ALPHA * 1.5)
    expect(history[2].subscription_agreement).toBeLessThan(history[1].subscription_agreement)
  })

  it('tracks document types independently', () => {
    const j: CalibrationJob = {
      week: 0,
      naive_hours: { subscription_agreement: 10, side_letter: 5 },
      actual_hours: { subscription_agreement: 15, side_letter: 4 },
    }
    const { current } = walkForwardFactors([j])
    expect(current.subscription_agreement).toBeCloseTo(1 - ALPHA + ALPHA * 1.5)
    expect(current.side_letter).toBeCloseTo(1 - ALPHA + ALPHA * 0.8)
  })

  it('starts unknown types at the 1.0 prior', () => {
    const { current } = walkForwardFactors([job(0, 10, 10)])
    expect(current.subscription_agreement).toBeCloseTo(1)
    expect(current.side_letter).toBeUndefined()
  })
})

describe('factorsForWeek', () => {
  it('returns the snapshot available for that week', () => {
    const result = walkForwardFactors([job(0, 10, 15)])
    expect(factorsForWeek(result, 1).subscription_agreement).toBeCloseTo(1 - ALPHA + ALPHA * 1.5)
  })

  it('falls back to the latest snapshot at or before the requested week', () => {
    const result = walkForwardFactors([job(0, 10, 15)])
    expect(factorsForWeek(result, 5).subscription_agreement).toBeCloseTo(1 - ALPHA + ALPHA * 1.5)
  })

  it('never applies future factors: week 0 sees an empty table', () => {
    const result = walkForwardFactors([job(0, 10, 15), job(1, 10, 12)])
    expect(factorsForWeek(result, 0)).toEqual({})
    expect(factorsForWeek(result, 1).subscription_agreement).toBeCloseTo(1 - ALPHA + ALPHA * 1.5)
    expect(factorsForWeek(result, 2).subscription_agreement).toBeCloseTo(result.current.subscription_agreement)
  })

  it('returns current factors when week is null', () => {
    const result = walkForwardFactors([job(0, 10, 15)])
    expect(factorsForWeek(result, null)).toEqual(result.current)
  })

  it('returns an empty table when there is no history at all', () => {
    expect(factorsForWeek({ current: {}, history: {} }, 0)).toEqual({})
  })
})
