import { DOC_TYPES } from '../types'
import type { ActualRow, DocType, EstimateRow, RequestRow, Status } from '../types'
import { factorsForWeek, walkForwardFactors, type CalibrationJob, type CalibrationResult, type FactorTable } from './calibration'
import { listActuals, listEstimates, listRequests } from './db'

export const num = (v: unknown) => (typeof v === 'number' ? v : Number.parseFloat(String(v)) || 0)

function latestBy<T extends { request_id: string }>(rows: T[], score: (r: T) => number): Map<string, T> {
  const m = new Map<string, T>()
  for (const r of rows) {
    const cur = m.get(r.request_id)
    if (!cur || score(r) > score(cur)) m.set(r.request_id, r)
  }
  return m
}

export function computeJobs(
  requests: RequestRow[],
  estimates: EstimateRow[],
  actuals: ActualRow[],
): CalibrationJob[] {
  const estByReq = latestBy(estimates, (e) => e.version)
  const actByReq = latestBy(actuals, (a) => new Date(a.completed_at).getTime())
  const jobs: CalibrationJob[] = []
  for (const r of requests) {
    if (r.status !== 'completed' || r.week == null) continue
    const est = estByReq.get(r.id)
    const act = actByReq.get(r.id)
    if (!est || !act) continue
    const naive_hours: Partial<Record<DocType, number>> = {}
    for (const li of est.line_items) naive_hours[li.doc_type] = (naive_hours[li.doc_type] ?? 0) + li.naive_hours
    const actual_hours: Partial<Record<DocType, number>> = {}
    for (const it of act.items) actual_hours[it.doc_type] = (actual_hours[it.doc_type] ?? 0) + it.hours
    jobs.push({ week: r.week, naive_hours, actual_hours })
  }
  return jobs.sort((a, b) => a.week - b.week)
}

const mape = (pairs: Array<{ est: number; act: number }>) => {
  if (pairs.length === 0) return null
  const mean = pairs.reduce((s, p) => s + Math.abs(p.est - p.act) / Math.max(p.act, 0.01), 0) / pairs.length
  return mean
}

export interface AnalyticsData {
  requests: RequestRow[]
  factors: CalibrationResult
  currentFactors: FactorTable
  weeklyMape: Array<{ week: number; naivePct: number | null; calibratedPct: number | null; completed: number }>
  scatter: Array<{ week: number; client: string; naive: number; calibrated: number; actual: number }>
  factorRows: Array<{ doc_type: DocType; factor: number; samples: number }>
  statusCounts: Record<Status, number>
  overall: { naivePct: number; calibratedPct: number; completed: number }
}

export async function loadAnalytics(): Promise<AnalyticsData> {
  const [requests, estimates, actuals] = await Promise.all([listRequests(), listEstimates(), listActuals()])
  const estByReq = latestBy(estimates, (e) => e.version)
  const actByReq = latestBy(actuals, (a) => new Date(a.completed_at).getTime())
  const jobs = computeJobs(requests, estimates, actuals)
  const factors = walkForwardFactors(jobs)

  const sampleCount: Record<string, number> = {}
  for (const j of jobs) {
    for (const type of Object.keys(j.naive_hours)) sampleCount[type] = (sampleCount[type] ?? 0) + 1
  }
  const factorRows = DOC_TYPES.filter((t) => factors.current[t] !== undefined).map((t) => ({
    doc_type: t,
    factor: factors.current[t],
    samples: sampleCount[t] ?? 0,
  }))

  const weekGroups = new Map<number, Array<{ naive: number; calibrated: number; actual: number }>>()
  const scatter: AnalyticsData['scatter'] = []
  for (const r of requests) {
    if (r.status !== 'completed' || r.week == null) continue
    const est = estByReq.get(r.id)
    const act = actByReq.get(r.id)
    if (!est || !act) continue
    const weekFactors = factorsForWeek(factors, r.week)
    let naive = 0
    let calibrated = 0
    for (const li of est.line_items) {
      naive += li.naive_hours
      calibrated += li.naive_hours * (weekFactors[li.doc_type] ?? 1)
    }
    const actual = act.items.reduce((s, it) => s + it.hours, 0)
    scatter.push({ week: r.week, client: r.client_name, naive: Math.round(naive * 100) / 100, calibrated: Math.round(calibrated * 100) / 100, actual: Math.round(actual * 100) / 100 })
    const group = weekGroups.get(r.week) ?? []
    group.push({ naive, calibrated, actual })
    weekGroups.set(r.week, group)
  }
  const weeks = [...weekGroups.keys()].sort((a, b) => a - b)
  const weeklyMape = weeks.map((week) => {
    const g = weekGroups.get(week) ?? []
    return {
      week,
      naivePct: mape(g.map((x) => ({ est: x.naive, act: x.actual }))),
      calibratedPct: mape(g.map((x) => ({ est: x.calibrated, act: x.actual }))),
      completed: g.length,
    }
  })
  const all = weeks.flatMap((w) => weekGroups.get(w) ?? [])
  const weeklyMapePct = weeklyMape.map((w) => ({
    week: w.week,
    naivePct: w.naivePct == null ? null : Math.round(w.naivePct * 1000) / 10,
    calibratedPct: w.calibratedPct == null ? null : Math.round(w.calibratedPct * 1000) / 10,
    completed: w.completed,
  }))

  const statusCounts = Object.fromEntries(
    ['new', 'scoped', 'estimated', 'in_progress', 'completed'].map((s) => [s, 0]),
  ) as Record<Status, number>
  for (const r of requests) statusCounts[r.status] += 1

  return {
    requests,
    factors,
    currentFactors: factors.current,
    weeklyMape: weeklyMapePct,
    scatter,
    factorRows,
    statusCounts,
    overall: {
      naivePct: (mape(all.map((x) => ({ est: x.naive, act: x.actual }))) ?? 0) * 100,
      calibratedPct: (mape(all.map((x) => ({ est: x.calibrated, act: x.actual }))) ?? 0) * 100,
      completed: all.length,
    },
  }
}

export async function loadCurrentFactors(): Promise<FactorTable> {
  const [requests, estimates, actuals] = await Promise.all([listRequests(), listEstimates(), listActuals()])
  return walkForwardFactors(computeJobs(requests, estimates, actuals)).current
}
