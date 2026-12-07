import { existsSync, readFileSync } from 'node:fs'
import { neon } from '@neondatabase/serverless'
import { estimateRequest, round2, RUBRIC_VERSION } from '../src/lib/rubric'
import { DOC_TYPE_LABELS } from '../src/types'
import type { ActualItem, DocType, Feature, ScopeDocument, Tier } from '../src/types'

function loadEnvFile() {
  if (!existsSync('.env')) return
  for (const line of readFileSync('.env', 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/)
    if (m && process.env[m[1]] === undefined) {
      process.env[m[1]] = m[2].replace(/^["']|["']$/g, '')
    }
  }
}
loadEnvFile()

const DATABASE_URL = process.env.DATABASE_URL ?? process.env.VITE_DATABASE_URL ?? ''
if (!DATABASE_URL) {
  console.error('Set DATABASE_URL (or VITE_DATABASE_URL) in your environment or .env, then rerun: npm run seed')
  process.exit(1)
}
const sql = neon(DATABASE_URL)

const SCHEMA = 'estimator_aduin'
const T = {
  requests: `${SCHEMA}.requests`,
  documents: `${SCHEMA}.documents`,
  missing_items: `${SCHEMA}.missing_items`,
  estimates: `${SCHEMA}.estimates`,
  actuals: `${SCHEMA}.actuals`,
}

const RESET = process.argv.includes('--reset')
const WEEKS_HISTORY = 9
const START = new Date('2026-09-28T09:00:00Z')

function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a += 0x6d2b79f5
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const rng = mulberry32(42)
const randInt = (min: number, max: number) => min + Math.floor(rng() * (max - min + 1))
const round1 = (n: number) => Math.round(n * 10) / 10

function weighted<T>(entries: Array<[T, number]>): T {
  const total = entries.reduce((s, [, w]) => s + w, 0)
  let r = rng() * total
  for (const [v, w] of entries) {
    r -= w
    if (r <= 0) return v
  }
  return entries[entries.length - 1][0]
}

function firstRow<T>(res: unknown): T {
  if (Array.isArray(res)) {
    if (res.length === 0) throw new Error('query returned no rows')
    const maybe = res[0] as { rows?: unknown }
    if (maybe && typeof maybe === 'object' && 'rows' in maybe && Array.isArray(maybe.rows)) {
      return (maybe.rows as T[])[0]
    }
    return res[0] as T
  }
  if (res && typeof res === 'object' && 'rows' in (res as Record<string, unknown>)) {
    const r = (res as { rows: T[] }).rows
    if (!r || r.length === 0) throw new Error('query returned no rows')
    return r[0]
  }
  throw new Error('unexpected query result shape')
}

const TRUE_FACTORS: Record<DocType, number> = {
  subscription_agreement: 1.3,
  lpa: 1.4,
  side_letter: 0.9,
  capital_call_notice: 0.85,
  aml_kyc_form: 1.05,
  other: 1.1,
}

const TYPE_WEIGHTS: Array<[DocType, number]> = [
  ['subscription_agreement', 0.34],
  ['side_letter', 0.24],
  ['aml_kyc_form', 0.15],
  ['capital_call_notice', 0.12],
  ['lpa', 0.09],
  ['other', 0.06],
]

const DOC_COUNT_WEIGHTS: Array<[number, number]> = [
  [1, 0.2],
  [2, 0.35],
  [3, 0.28],
  [4, 0.17],
]

const DOC_PROFILES: Record<
  DocType,
  { pages: [number, number]; fields: [number, number]; tiers: Array<[Tier, number]>; features: Array<[Feature, number]> }
> = {
  subscription_agreement: {
    pages: [12, 30],
    fields: [60, 110],
    tiers: [
      ['standard', 0.6],
      ['complex', 0.3],
      ['very_complex', 0.1],
    ],
    features: [
      ['tables', 0.5],
      ['wet_signature', 0.6],
      ['conditional_logic', 0.3],
      ['non_english', 0.1],
    ],
  },
  lpa: {
    pages: [60, 140],
    fields: [40, 80],
    tiers: [
      ['complex', 0.55],
      ['very_complex', 0.45],
    ],
    features: [
      ['conditional_logic', 0.6],
      ['multi_jurisdiction', 0.5],
      ['tables', 0.4],
    ],
  },
  side_letter: {
    pages: [3, 8],
    fields: [15, 40],
    tiers: [
      ['simple', 0.5],
      ['standard', 0.5],
    ],
    features: [['conditional_logic', 0.25]],
  },
  capital_call_notice: {
    pages: [2, 5],
    fields: [15, 30],
    tiers: [
      ['simple', 0.6],
      ['standard', 0.4],
    ],
    features: [['calculations', 0.6]],
  },
  aml_kyc_form: {
    pages: [4, 10],
    fields: [20, 50],
    tiers: [
      ['simple', 0.55],
      ['standard', 0.45],
    ],
    features: [['multi_jurisdiction', 0.2]],
  },
  other: {
    pages: [2, 12],
    fields: [10, 40],
    tiers: [
      ['simple', 0.35],
      ['standard', 0.5],
      ['complex', 0.15],
    ],
    features: [
      ['tables', 0.2],
      ['non_english', 0.15],
    ],
  },
}

const CLIENTS = [
  'Meridian Capital',
  'Harborview Partners',
  'Stonebridge Fund Admin',
  'Atlas Growth Fund',
  'Northgate Ventures',
  'Crestline Private Markets',
  'Bluewater Capital',
  'Lakeshore Asset Management',
  'Fairview Capital Partners',
  'Redwood Peak Advisors',
]

const ASSUMPTIONS = ['Page and field counts estimated from the client email', 'Standard digitization workflow template applies']
const RISKS = ['Client may add documents after scope confirmation']

const EMAIL_A = [
  'Hi team,',
  '',
  'Please see attached the closing set for Fund II. We need these digitized before our investor portal goes live on the 28th:',
  '- 3 subscription agreements (~18 pages each) — one has a Spanish translation',
  '- 2 side letters with MFN clauses',
  '- 1 capital call notice template with calculations',
  '',
  'Let me know if anything is missing from our side and how long this will take.',
  '',
  'Thanks,',
  'Jordan',
].join('\n')

const EMAIL_B = [
  'Hello,',
  '',
  'We are onboarding a new fund and would like a quote for digitizing the following:',
  '- LPA (~120 pages) — we mainly need the capital call mechanics and distribution waterfall sections turned into form logic',
  '- 5 subscription agreements with jurisdiction-specific addenda (US, UK, Singapore)',
  '- 6 AML/KYC forms',
  '',
  'Could you confirm scope, turnaround, and cost?',
  '',
  'Best,',
  'Priya',
].join('\n')

function makeDoc(type: DocType, seq: number): ScopeDocument {
  const p = DOC_PROFILES[type]
  return {
    name: `${DOC_TYPE_LABELS[type]}${seq > 1 ? ` #${seq}` : ''}`,
    doc_type: type,
    page_count: randInt(p.pages[0], p.pages[1]),
    field_count: randInt(p.fields[0], p.fields[1]),
    tier: weighted(p.tiers),
    features: p.features.filter(([, prob]) => rng() < prob).map(([f]) => f),
  }
}

function makeBatch(week: number, idx: number) {
  const client = CLIENTS[(week * 3 + idx) % CLIENTS.length]
  const nDocs = weighted(DOC_COUNT_WEIGHTS)
  const docs: ScopeDocument[] = []
  const counts: Partial<Record<DocType, number>> = {}
  for (let k = 0; k < nDocs; k++) {
    const type = weighted(TYPE_WEIGHTS)
    counts[type] = (counts[type] ?? 0) + 1
    docs.push(makeDoc(type, counts[type] as number))
  }
  const receivedAt = new Date(START.getTime() + week * 7 * 86400000 + randInt(0, 5) * 86400000 + randInt(0, 8) * 3600000)
  const title = `${nDocs} document${nDocs > 1 ? 's' : ''} for digitization`
  const summary = docs.map((d) => d.name).join(', ')
  const rawText = [
    'Hi team,',
    '',
    `Please find the latest batch for ${client} below. We would like these converted into digital forms:`,
    ...docs.map((d) => `- ${d.name}${d.page_count != null ? ` (~${d.page_count} pages)` : ''}`),
    '',
    'Please confirm scope, turnaround, and cost.',
    '',
    'Thanks,',
    `${client} team`,
  ].join('\n')
  return { client, docs, receivedAt, title, summary, rawText }
}

async function insertRequest(input: {
  client: string
  title: string
  rawText: string
  summary: string
  status: string
  week: number
  receivedAt: Date
  assumptions: string[]
  risks: string[]
}): Promise<{ id: string }> {
  const res = await sql.query(
    `insert into ${T.requests} (client_name, title, raw_text, summary, status, assumptions, risks, week, received_at) values ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8, $9) returning id`,
    [
      input.client,
      input.title,
      input.rawText,
      input.summary,
      input.status,
      JSON.stringify(input.assumptions),
      JSON.stringify(input.risks),
      input.week,
      input.receivedAt.toISOString(),
    ],
  )
  return firstRow<{ id: string }>(res)
}

async function insertDoc(requestId: string, d: ScopeDocument): Promise<void> {
  await sql.query(
    `insert into ${T.documents} (request_id, name, doc_type, page_count, field_count, tier, features, notes) values ($1, $2, $3, $4, $5, $6, $7::jsonb, $8)`,
    [requestId, d.name, d.doc_type, d.page_count, d.field_count, d.tier, JSON.stringify(d.features), d.notes ?? ''],
  )
}

async function insertEstimate(requestId: string, est: ReturnType<typeof estimateRequest>): Promise<void> {
  await sql.query(
    `insert into ${T.estimates} (request_id, version, rubric_version, calibrated, factor_snapshot, line_items, total_hours, confidence) values ($1, 1, $2, false, $3::jsonb, $4::jsonb, $5, $6)`,
    [requestId, RUBRIC_VERSION, '{}', JSON.stringify(est.line_items), est.naive_total, est.confidence],
  )
}

async function main() {
  const existing = firstRow<{ count: number }>(await sql.query(`select count(*)::int as count from ${T.requests}`))
  if (existing.count > 0) {
    if (!RESET) {
      console.error(`Database already contains ${existing.count} requests. Rerun with --reset to clear and reseed.`)
      process.exit(1)
    }
    await sql.query(`truncate table ${T.actuals}, ${T.estimates}, ${T.missing_items}, ${T.documents}, ${T.requests}`)
    console.log('Cleared existing data')
  }

  const naiveErrors: number[] = []
  let completedCount = 0
  let estimateCount = 0

  for (let week = 0; week < WEEKS_HISTORY; week++) {
    const nReq = randInt(4, 6)
    for (let i = 0; i < nReq; i++) {
      const b = makeBatch(week, i)
      const est = estimateRequest(b.docs)
      const req = await insertRequest({
        client: b.client,
        title: b.title,
        rawText: b.rawText,
        summary: b.summary,
        status: 'completed',
        week,
        receivedAt: b.receivedAt,
        assumptions: ASSUMPTIONS,
        risks: RISKS,
      })
      for (const d of b.docs) await insertDoc(req.id, d)
      await insertEstimate(req.id, est)
      estimateCount++
      const items: ActualItem[] = est.line_items.map((li) => ({
        document_name: li.document_name,
        doc_type: li.doc_type,
        hours: round1(li.naive_hours * TRUE_FACTORS[li.doc_type] * (0.9 + rng() * 0.22)),
      }))
      const total = round2(items.reduce((s, x) => s + x.hours, 0))
      const completedAt = new Date(b.receivedAt.getTime() + randInt(2, 10) * 86400000)
      await sql.query(`insert into ${T.actuals} (request_id, items, total_hours, completed_at, notes) values ($1, $2::jsonb, $3, $4, $5)`, [
        req.id,
        JSON.stringify(items),
        total,
        completedAt.toISOString(),
        '',
      ])
      completedCount++
      naiveErrors.push(Math.abs(total - est.naive_total) / total)
    }
  }

  const w9 = WEEKS_HISTORY
  const at = (offsetDays: number) => new Date(START.getTime() + (w9 * 7 + offsetDays) * 86400000)
  await insertRequest({
    client: 'Meridian Capital',
    title: 'Fund II closing set for investor portal',
    rawText: EMAIL_A,
    summary: '3 subscription agreements, 2 side letters, 1 capital call notice',
    status: 'new',
    week: w9,
    receivedAt: at(0),
    assumptions: [],
    risks: [],
  })
  await insertRequest({
    client: 'Northgate Ventures',
    title: 'New fund onboarding — quote request',
    rawText: EMAIL_B,
    summary: 'LPA, 5 subscription agreements with addenda, 6 AML/KYC forms',
    status: 'new',
    week: w9,
    receivedAt: at(1),
    assumptions: [],
    risks: [],
  })
  for (const [idx, status] of [
    [2, 'estimated'],
    [3, 'in_progress'],
  ] as Array<[number, string]>) {
    const b = makeBatch(w9, idx)
    const req = await insertRequest({
      client: b.client,
      title: b.title,
      rawText: b.rawText,
      summary: b.summary,
      status,
      week: w9,
      receivedAt: b.receivedAt,
      assumptions: ASSUMPTIONS,
      risks: RISKS,
    })
    for (const d of b.docs) await insertDoc(req.id, d)
    await insertEstimate(req.id, estimateRequest(b.docs))
    estimateCount++
  }

  const mape = naiveErrors.reduce((s, x) => s + x, 0) / Math.max(naiveErrors.length, 1)
  console.log(`Seeded ${completedCount} completed requests with estimates + actuals`)
  console.log(`Seeded live-demo requests: 2 new, 1 estimated, 1 in_progress (total estimates: ${estimateCount})`)
  console.log(`Naive-estimate MAPE on completed history: ${(mape * 100).toFixed(1)}%`)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
