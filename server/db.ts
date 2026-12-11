import { neon } from '@neondatabase/serverless'
import type {
  ActualItem,
  ActualRow,
  Confidence,
  CreateRequestInput,
  DocumentRow,
  EstimateLineItem,
  EstimateRow,
  MissingItem,
  MissingItemRow,
  RequestRow,
  ScopeDocument,
  Status,
} from '../src/types.ts'

export const SCHEMA = 'estimator_aduin'

const T = {
  requests: `${SCHEMA}.requests`,
  documents: `${SCHEMA}.documents`,
  missing_items: `${SCHEMA}.missing_items`,
  estimates: `${SCHEMA}.estimates`,
  actuals: `${SCHEMA}.actuals`,
}

function getDatabaseUrl(): string {
  return (process.env.DATABASE_URL || process.env.VITE_DATABASE_URL || '').trim()
}

export const isDbConfigured = () => getDatabaseUrl().length > 0

let cachedSql: ReturnType<typeof neon> | null = null
let cachedDbUrl = ''

export function getSql() {
  const url = getDatabaseUrl()
  if (!url) return null
  if (!cachedSql || cachedDbUrl !== url) {
    cachedSql = neon(url)
    cachedDbUrl = url
  }
  return cachedSql
}

async function q<T>(query: string, params: unknown[] = []): Promise<T[]> {
  const sql = getSql()
  if (!sql) throw new Error('Database not configured: set DATABASE_URL (or VITE_DATABASE_URL) in server environment.')
  const res = (await sql.query(query, params)) as unknown as T[]
  return res ?? []
}

export async function listRequests(): Promise<RequestRow[]> {
  return q<RequestRow>(`select * from ${T.requests} order by received_at desc`)
}

export interface RequestDetail {
  request: RequestRow
  documents: DocumentRow[]
  missing_items: MissingItemRow[]
  estimates: EstimateRow[]
  actuals: ActualRow[]
}

export async function getRequest(id: string): Promise<RequestDetail | null> {
  const [request] = await q<RequestRow>(`select * from ${T.requests} where id = $1`, [id])
  if (!request) return null
  const [documents, missing_items, estimates, actuals] = await Promise.all([
    q<DocumentRow>(`select * from ${T.documents} where request_id = $1 order by name`, [id]),
    q<MissingItemRow>(`select * from ${T.missing_items} where request_id = $1 order by id`, [id]),
    q<EstimateRow>(`select * from ${T.estimates} where request_id = $1 order by version desc`, [id]),
    q<ActualRow>(`select * from ${T.actuals} where request_id = $1 order by completed_at desc`, [id]),
  ])
  return { request, documents, missing_items, estimates, actuals }
}

export async function createRequest(input: CreateRequestInput): Promise<RequestRow> {
  const [request] = await q<RequestRow>(
    `insert into ${T.requests} (client_name, title, raw_text, summary, status, assumptions, risks, week) values ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8) returning *`,
    [
      input.client_name,
      input.title,
      input.raw_text,
      input.summary,
      'new',
      JSON.stringify(input.assumptions),
      JSON.stringify(input.risks),
      input.week ?? null,
    ],
  )
  await replaceDocuments(request.id, input.documents)
  await replaceMissingItems(request.id, input.missing_info)
  return request
}

export async function replaceDocuments(requestId: string, docs: ScopeDocument[]): Promise<void> {
  await q(`delete from ${T.documents} where request_id = $1`, [requestId])
  for (const d of docs) {
    await q(
      `insert into ${T.documents} (request_id, name, doc_type, page_count, field_count, tier, features, notes) values ($1, $2, $3, $4, $5, $6, $7::jsonb, $8)`,
      [requestId, d.name, d.doc_type, d.page_count, d.field_count, d.tier, JSON.stringify(d.features), d.notes ?? ''],
    )
  }
}

export async function replaceMissingItems(requestId: string, items: MissingItem[]): Promise<void> {
  await q(`delete from ${T.missing_items} where request_id = $1`, [requestId])
  for (const m of items) {
    await q(
      `insert into ${T.missing_items} (request_id, question, why_it_matters, blocking) values ($1, $2, $3, $4)`,
      [requestId, m.question, m.why_it_matters ?? '', m.blocking ?? false],
    )
  }
}

export async function setRequestStatus(id: string, status: Status): Promise<void> {
  await q(`update ${T.requests} set status = $2 where id = $1`, [id, status])
}

export interface NewEstimate {
  rubric_version: string
  calibrated: boolean
  factor_snapshot: Record<string, number>
  line_items: EstimateLineItem[]
  total_hours: number
  confidence: Confidence
}

export async function addEstimate(requestId: string, data: NewEstimate): Promise<EstimateRow> {
  const [c] = await q<{ count: string }>(`select count(*) as count from ${T.estimates} where request_id = $1`, [requestId])
  const version = Number(c.count) + 1
  const [row] = await q<EstimateRow>(
    `insert into ${T.estimates} (request_id, version, rubric_version, calibrated, factor_snapshot, line_items, total_hours, confidence) values ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7, $8) returning *`,
    [
      requestId,
      version,
      data.rubric_version,
      data.calibrated,
      JSON.stringify(data.factor_snapshot),
      JSON.stringify(data.line_items),
      data.total_hours,
      data.confidence,
    ],
  )
  await setRequestStatus(requestId, 'estimated')
  return row
}

export async function addActual(requestId: string, items: ActualItem[], notes = ''): Promise<ActualRow> {
  const total = Math.round(items.reduce((s, i) => s + i.hours, 0) * 100) / 100
  const [row] = await q<ActualRow>(
    `insert into ${T.actuals} (request_id, items, total_hours, notes) values ($1, $2::jsonb, $3, $4) returning *`,
    [requestId, JSON.stringify(items), total, notes],
  )
  await setRequestStatus(requestId, 'completed')
  return row
}

export async function listEstimates(): Promise<EstimateRow[]> {
  return q<EstimateRow>(`select * from ${T.estimates} order by created_at`)
}

export async function listActuals(): Promise<ActualRow[]> {
  return q<ActualRow>(`select * from ${T.actuals} order by completed_at`)
}
