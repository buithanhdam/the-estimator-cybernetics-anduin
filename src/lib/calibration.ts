import type { DocType } from '../types'

export const ALPHA = 0.35

export interface CalibrationJob {
  week: number
  naive_hours: Partial<Record<DocType, number>>
  actual_hours: Partial<Record<DocType, number>>
}

export type FactorTable = Record<string, number>

export interface CalibrationResult {
  current: FactorTable
  history: Record<number, FactorTable>
}

export function walkForwardFactors(jobs: CalibrationJob[]): CalibrationResult {
  const current: FactorTable = {}
  const history: Record<number, FactorTable> = {}
  const sorted = [...jobs].sort((a, b) => a.week - b.week)
  let i = 0
  while (i < sorted.length) {
    const week = sorted[i].week
    while (i < sorted.length && sorted[i].week === week) {
      const job = sorted[i]
      for (const type of Object.keys(job.naive_hours)) {
        const naive = job.naive_hours[type as DocType] ?? 0
        if (!(naive > 0)) continue
        const actual = job.actual_hours[type as DocType] ?? 0
        const ratio = actual / naive
        current[type] = (1 - ALPHA) * (current[type] ?? 1) + ALPHA * ratio
      }
      i += 1
    }
    history[week + 1] = { ...current }
  }
  return { current: { ...current }, history }
}

export function factorsForWeek(result: CalibrationResult, week: number | null | undefined): FactorTable {
  if (week == null) return result.current
  const keys = Object.keys(result.history)
    .map(Number)
    .sort((a, b) => a - b)
  let chosen: FactorTable | undefined
  for (const k of keys) {
    if (k <= week) chosen = result.history[k]
  }
  return chosen ?? {}
}
