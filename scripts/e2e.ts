import { loadEnvFile } from './env'
import { loadAnalytics, loadCurrentFactors } from '../src/lib/analytics'
import { addActual, addEstimate, createRequest } from '../src/lib/db'
import { isLlmConfigured, parseIntakeWithLlm } from '../src/lib/llm'
import { estimateRequest, RUBRIC_VERSION } from '../src/lib/rubric'
import { SAMPLE_EMAILS } from '../src/lib/samples'
import type { ActualItem } from '../src/types'

loadEnvFile()

const round1 = (n: number) => Math.round(n * 10) / 10

async function main() {
  console.log('1) Parsing sample email with GLM…')
  if (!isLlmConfigured()) {
    throw new Error('LLM key missing — set VITE_LLM_API_KEY in .env')
  }
  const sample = SAMPLE_EMAILS[0].text
  const scope = await parseIntakeWithLlm(sample)
  console.log(`   client: ${scope.client ?? '(unknown)'} · documents: ${scope.documents.length} · missing info: ${scope.missing_info.length}`)
  console.log(`   types: ${scope.documents.map((d) => `${d.name} (${d.doc_type}, ${d.page_count ?? '?'}p)`).join(' | ')}`)

  console.log('2) Creating request in Neon…')
  const req = await createRequest({
    client_name: scope.client || 'E2E Test Client',
    title: 'E2E test — Fund II closing set',
    raw_text: sample,
    summary: scope.summary ?? '',
    assumptions: scope.assumptions,
    risks: scope.risks,
    documents: scope.documents,
    missing_info: scope.missing_info,
    week: null,
  })
  console.log(`   request id: ${req.id}`)

  console.log('3) Learning calibration factors from completed history…')
  const factors = await loadCurrentFactors()
  const factorText = Object.entries(factors)
    .map(([k, v]) => `${k}=${v.toFixed(2)}`)
    .join(', ')
  console.log(`   factors: ${factorText || 'none yet (no completed history)'}`)

  console.log('4) Generating calibrated estimate…')
  const est = estimateRequest(scope.documents, factors)
  console.log(`   naive=${est.naive_total}h · calibrated=${est.calibrated_total}h · confidence=${est.confidence}`)
  await addEstimate(req.id, {
    rubric_version: RUBRIC_VERSION,
    calibrated: true,
    factor_snapshot: factors,
    line_items: est.line_items,
    total_hours: est.calibrated_total,
    confidence: est.confidence,
  })

  console.log('5) Logging actuals and completing…')
  const items: ActualItem[] = est.line_items.map((li) => ({
    document_name: li.document_name,
    doc_type: li.doc_type,
    hours: round1(li.naive_hours * 1.15),
  }))
  await addActual(req.id, items, 'e2e test run')

  console.log('6) Loading analytics…')
  const a = await loadAnalytics()
  console.log(`   status counts: ${JSON.stringify(a.statusCounts)}`)
  console.log(
    `   overall MAPE — naive ${a.overall.naivePct.toFixed(1)}% vs calibrated ${a.overall.calibratedPct.toFixed(1)}% (n=${a.overall.completed})`,
  )
  console.log(
    `   weekly: ${a.weeklyMape.map((w) => `w${w.week} ${w.naivePct ?? '-'}% → ${w.calibratedPct ?? '-'}%`).join(' | ')}`,
  )
  console.log('E2E OK — parse → create → estimate → actual → analytics all worked')
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
