import { useCallback, useEffect, useMemo, useState } from 'react'
import { useParams } from 'react-router-dom'
import ScopeEditor from '../components/ScopeEditor'
import { Badge, ErrorBox, Section, Spinner, StatusBadge, fmtDate, fmtHours, num } from '../components/ui'
import { addActual, addEstimate, getRequest, replaceDocuments, setRequestStatus } from '../lib/db'
import { loadCurrentFactors, num as toNum } from '../lib/analytics'
import type { FactorTable } from '../lib/calibration'
import type { ActualItem } from '../types'
import { RUBRIC_VERSION, estimateRequest } from '../lib/rubric'
import type { RequestDetail as Detail } from '../lib/db'
import type { EstimateRow, ScopeDocument } from '../types'

const inputCls =
  'w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm focus:border-sky-500 focus:outline-none focus:ring-1 focus:ring-sky-500'

export default function RequestDetailPage() {
  const { id } = useParams()
  const [data, setData] = useState<Detail | null>(null)
  const [factors, setFactors] = useState<FactorTable>({})
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [editingScope, setEditingScope] = useState(false)
  const [scopeDraft, setScopeDraft] = useState<ScopeDocument[]>([])
  const [calibrated, setCalibrated] = useState(true)
  const [actualHours, setActualHours] = useState<Record<string, string>>({})
  const [notes, setNotes] = useState('')
  const [copied, setCopied] = useState(false)

  const load = useCallback(async () => {
    if (!id) return
    setError('')
    try {
      const d = await getRequest(id)
      setData(d)
      if (d) setScopeDraft(d.documents)
    } catch (e) {
      setError((e as Error).message)
    }
  }, [id])

  useEffect(() => {
    void load()
    void loadCurrentFactors()
      .then(setFactors)
      .catch(() => setFactors({}))
  }, [load])

  const latestEstimate: EstimateRow | null = useMemo(() => data?.estimates[0] ?? null, [data])
  const latestActual = useMemo(() => data?.actuals[0] ?? null, [data])

  const estimatedItems = useMemo(() => {
    if (!data) return []
    if (latestEstimate) return latestEstimate.line_items.map((li, i) => ({ index: i, name: li.document_name, doc_type: li.doc_type, estimated: li.naive_hours }))
    return data.documents.map((d, i) => ({ index: i, name: d.name, doc_type: d.doc_type, estimated: 0 }))
  }, [data, latestEstimate])

  const generateEstimate = async () => {
    if (!data) return
    setBusy(true)
    setError('')
    try {
      const est = estimateRequest(data.documents, calibrated ? factors : {})
      await addEstimate(data.request.id, {
        rubric_version: RUBRIC_VERSION,
        calibrated,
        factor_snapshot: calibrated ? factors : {},
        line_items: est.line_items,
        total_hours: calibrated ? est.calibrated_total : est.naive_total,
        confidence: est.confidence,
      })
      await load()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const saveScope = async () => {
    if (!data) return
    setBusy(true)
    setError('')
    try {
      await replaceDocuments(data.request.id, scopeDraft)
      await setRequestStatus(data.request.id, data.request.status === 'new' ? 'scoped' : data.request.status)
      setEditingScope(false)
      await load()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const markCompleted = async () => {
    if (!data) return
    setBusy(true)
    setError('')
    try {
      const items: ActualItem[] = estimatedItems.map((it) => ({
        document_name: it.name,
        doc_type: it.doc_type,
        hours: Math.round((Number.parseFloat(actualHours[String(it.index)] ?? '') || it.estimated) * 10) / 10,
      }))
      await addActual(data.request.id, items, notes)
      await load()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const copyMissingEmail = async () => {
    if (!data) return
    const q = data.missing_items.map((m, i) => `${i + 1}. ${m.question}${m.why_it_matters ? ` (${m.why_it_matters})` : ''}`).join('\n')
    const text = `Hi ${data.request.client_name},\n\nBefore we confirm the scope and timeline, could you help us with the following:\n\n${q}\n\nThank you!`
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      setError('Clipboard write failed — select the questions manually.')
    }
  }

  if (!id) return <ErrorBox message="Missing request id." />
  if (error && !data) return <ErrorBox message={error} />
  if (!data) return <Spinner />
  const { request, documents, missing_items, estimates } = data

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-semibold">{request.client_name}</h1>
            <StatusBadge status={request.status} />
          </div>
          <p className="text-sm text-slate-600">{request.title}</p>
          <p className="text-xs text-slate-500">Received {fmtDate(request.received_at)}</p>
        </div>
      </div>

      {error ? <ErrorBox message={error} /> : null}
      {request.summary ? <p className="text-sm text-slate-600">{request.summary}</p> : null}

      <Section
        title={`Scope — ${documents.length} document${documents.length === 1 ? '' : 's'}`}
        actions={
          <div className="flex gap-2">
            <button
              type="button"
              className="rounded-md border border-slate-300 px-2.5 py-1 text-xs text-slate-600 hover:bg-slate-50"
              onClick={() => {
                setScopeDraft(documents)
                setEditingScope((v) => !v)
              }}
            >
              {editingScope ? 'Cancel edit' : 'Edit scope'}
            </button>
            {editingScope ? (
              <button type="button" className="rounded-md bg-sky-600 px-2.5 py-1 text-xs text-white hover:bg-sky-700 disabled:opacity-50" onClick={saveScope} disabled={busy}>
                Save scope
              </button>
            ) : null}
          </div>
        }
      >
        {editingScope ? (
          <ScopeEditor docs={scopeDraft} onChange={setScopeDraft} />
        ) : documents.length === 0 ? (
          <p className="text-sm text-slate-500">No documents scoped yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
                  <th className="py-2 pr-3">Document</th>
                  <th className="py-2 pr-3">Type</th>
                  <th className="py-2 pr-3 text-right">Pages</th>
                  <th className="py-2 pr-3 text-right">Fields</th>
                  <th className="py-2 pr-3">Tier</th>
                  <th className="py-2 pr-3">Features</th>
                </tr>
              </thead>
              <tbody>
                {documents.map((d) => (
                  <tr key={d.id} className="border-b border-slate-100">
                    <td className="py-2 pr-3 font-medium text-slate-800">{d.name}</td>
                    <td className="py-2 pr-3 text-slate-600">{d.doc_type.replace(/_/g, ' ')}</td>
                    <td className="py-2 pr-3 text-right text-slate-600">{d.page_count ?? '—'}</td>
                    <td className="py-2 pr-3 text-right text-slate-600">{d.field_count ?? '—'}</td>
                    <td className="py-2 pr-3">
                      <Badge tone={d.tier === 'simple' ? 'green' : d.tier === 'standard' ? 'blue' : d.tier === 'complex' ? 'amber' : 'red'}>
                        {d.tier.replace('_', ' ')}
                      </Badge>
                    </td>
                    <td className="py-2 pr-3 text-xs text-slate-500">{d.features.length > 0 ? d.features.map((f) => f.replace(/_/g, ' ')).join(', ') : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      <Section
        title={`Missing information — ${missing_items.length}`}
        actions={
          missing_items.length > 0 ? (
            <button type="button" className="rounded-md border border-slate-300 px-2.5 py-1 text-xs text-slate-600 hover:bg-slate-50" onClick={copyMissingEmail}>
              {copied ? 'Copied!' : 'Copy questions as email'}
            </button>
          ) : undefined
        }
      >
        {missing_items.length === 0 ? (
          <p className="text-sm text-slate-500">No open questions.</p>
        ) : (
          <ul className="space-y-2">
            {missing_items.map((m) => (
              <li key={m.id} className="rounded-md border border-slate-200 p-3 text-sm">
                <div className="flex items-start gap-2">
                  <span className="font-medium text-slate-800">{m.question}</span>
                  {m.blocking ? <Badge tone="red">blocking</Badge> : null}
                </div>
                {m.why_it_matters ? <div className="mt-1 text-xs text-slate-500">Why it matters: {m.why_it_matters}</div> : null}
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section
        title="Estimate"
        actions={
          <div className="flex items-center gap-2">
            <label className="flex cursor-pointer items-center gap-1.5 text-xs text-slate-600">
              <input type="checkbox" checked={calibrated} onChange={(e) => setCalibrated(e.target.checked)} />
              Apply calibration factors
            </label>
            <button
              type="button"
              className="rounded-md bg-violet-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-violet-700 disabled:opacity-50"
              onClick={generateEstimate}
              disabled={busy || documents.length === 0}
            >
              Generate estimate
            </button>
          </div>
        }
      >
        {latestEstimate ? (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-3">
              <Badge tone={latestEstimate.calibrated ? 'violet' : 'slate'}>
                v{latestEstimate.version} · {latestEstimate.calibrated ? 'calibrated' : 'naive'} · rubric {latestEstimate.rubric_version}
              </Badge>
              <Badge tone={latestEstimate.confidence === 'high' ? 'green' : latestEstimate.confidence === 'medium' ? 'amber' : 'red'}>
                confidence: {latestEstimate.confidence}
              </Badge>
              <div className="text-xl font-semibold text-slate-800">{fmtHours(toNum(latestEstimate.total_hours))}</div>
            </div>
            {latestEstimate.calibrated && Object.keys(latestEstimate.factor_snapshot).length > 0 ? (
              <p className="text-xs text-slate-500">
                Factors applied:{' '}
                {Object.entries(latestEstimate.factor_snapshot)
                  .map(([k, v]) => `${k.replace(/_/g, ' ')} ×${v.toFixed(2)}`)
                  .join(' · ')}
              </p>
            ) : null}
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
                    <th className="py-2 pr-3">Document</th>
                    <th className="py-2 pr-3 text-right">Naive</th>
                    <th className="py-2 pr-3 text-right">Calibrated</th>
                    <th className="py-2 pr-3">Rubric breakdown</th>
                  </tr>
                </thead>
                <tbody>
                  {latestEstimate.line_items.map((li, i) => (
                    <tr key={i} className="border-b border-slate-100 align-top">
                      <td className="py-2 pr-3 font-medium text-slate-800">{li.document_name}</td>
                      <td className="py-2 pr-3 text-right text-slate-600">{fmtHours(li.naive_hours)}</td>
                      <td className="py-2 pr-3 text-right font-medium text-slate-800">{fmtHours(li.calibrated_hours)}</td>
                      <td className="py-2 pr-3 text-xs text-slate-500">
                        {li.breakdown.map((b, bi) => (
                          <div key={bi}>{b}</div>
                        ))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {estimates.length > 1 ? (
              <p className="text-xs text-slate-500">
                Earlier versions:{' '}
                {estimates
                  .slice(1)
                  .map((e) => `v${e.version} (${fmtHours(num(e.total_hours))}${e.calibrated ? ', calibrated' : ''})`)
                  .join(' · ')}
              </p>
            ) : null}
          </div>
        ) : (
          <p className="text-sm text-slate-500">No estimate yet — review the scope, then generate one. Toggle calibration to compare naive vs learned factors.</p>
        )}
      </Section>

      <Section title={latestActual ? 'Actual hours (logged)' : 'Log actual hours'}>
        {latestActual ? (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-3">
              <Badge tone="green">completed {fmtDate(latestActual.completed_at)}</Badge>
              <div className="text-xl font-semibold text-slate-800">{fmtHours(toNum(latestActual.total_hours))}</div>
              {latestEstimate ? (
                (() => {
                  const est = toNum(latestEstimate.total_hours)
                  const act = toNum(latestActual.total_hours)
                  const delta = Math.round(((act - est) / Math.max(act, 0.01)) * 100)
                  return (
                    <span className={`text-sm font-medium ${Math.abs(delta) <= 10 ? 'text-emerald-600' : 'text-amber-600'}`}>
                      estimate was {delta >= 0 ? `${delta}% under` : `${-delta}% over`} actual
                    </span>
                  )
                })()
              ) : null}
            </div>
            <ul className="list-disc pl-5 text-sm text-slate-600">
              {latestActual.items.map((it, i) => (
                <li key={i}>
                  {it.document_name}: {fmtHours(it.hours)} <span className="text-xs text-slate-400">({it.doc_type.replace(/_/g, ' ')})</span>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <div className="space-y-3">
            {estimatedItems.length === 0 ? (
              <p className="text-sm text-slate-500">Generate an estimate first (or scope documents) to log actuals.</p>
            ) : (
              <>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {estimatedItems.map((it) => (
                    <label key={it.index} className="flex items-center justify-between gap-2 rounded-md border border-slate-200 px-3 py-2 text-sm">
                      <span className="text-slate-700">{it.name}</span>
                      <input
                        type="number"
                        min={0}
                        step={0.1}
                        className={`${inputCls} w-24`}
                        value={actualHours[String(it.index)] ?? ''}
                        placeholder={String(it.estimated)}
                        onChange={(e) => setActualHours({ ...actualHours, [String(it.index)]: e.target.value })}
                      />
                    </label>
                  ))}
                </div>
                <input className={inputCls} value={notes} placeholder="Notes (optional)" onChange={(e) => setNotes(e.target.value)} />
                <button
                  type="button"
                  className="rounded-md bg-emerald-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
                  onClick={markCompleted}
                  disabled={busy}
                >
                  Mark completed with actuals
                </button>
              </>
            )}
          </div>
        )}
      </Section>
    </div>
  )
}
