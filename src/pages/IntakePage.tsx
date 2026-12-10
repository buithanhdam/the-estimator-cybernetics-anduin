import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import ScopeEditor from '../components/ScopeEditor'
import { Badge, ErrorBox, Section } from '../components/ui'
import { createRequest } from '../lib/db'
import { heuristicParse } from '../lib/fallbackParse'
import { parseIntakeWithLlm, isLlmConfigured } from '../lib/llm'
import { SAMPLE_EMAILS } from '../lib/samples'
import type { ParsedScope } from '../types'

const inputCls =
  'w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-sky-500 focus:outline-none focus:ring-1 focus:ring-sky-500'

export default function IntakePage() {
  const nav = useNavigate()
  const [rawText, setRawText] = useState('')
  const [scope, setScope] = useState<ParsedScope | null>(null)
  const [parser, setParser] = useState<'ai' | 'heuristic' | null>(null)
  const [client, setClient] = useState('')
  const [title, setTitle] = useState('')
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const runParse = async () => {
    setError('')
    if (!rawText.trim()) {
      setError('Paste the client email first.')
      return
    }
    setLoading(true)
    try {
      let s: ParsedScope
      if (isLlmConfigured()) {
        try {
          s = await parseIntakeWithLlm(rawText)
          setParser('ai')
        } catch (e) {
          s = heuristicParse(rawText)
          setParser('heuristic')
          setError(`AI parse failed — used the heuristic fallback instead. (${(e as Error).message})`)
        }
      } else {
        s = heuristicParse(rawText)
        setParser('heuristic')
        setError('LLM key not configured — used the heuristic fallback. Set VITE_LLM_API_KEY for AI parsing.')
      }
      setScope(s)
      setClient(s.client ?? '')
      setTitle(s.title ?? 'New digitization request')
    } finally {
      setLoading(false)
    }
  }

  const save = async () => {
    if (!scope) return
    setSaving(true)
    setError('')
    try {
      const req = await createRequest({
        client_name: client || 'Unknown client',
        title: title || 'New digitization request',
        raw_text: rawText,
        summary: scope.summary ?? '',
        assumptions: scope.assumptions,
        risks: scope.risks,
        documents: scope.documents,
        missing_info: scope.missing_info,
        week: null,
      })
      nav(`/requests/${req.id}`)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">New intake</h1>
        {parser ? <Badge tone={parser === 'ai' ? 'violet' : 'amber'}>{parser === 'ai' ? 'AI parse' : 'heuristic parse'}</Badge> : null}
      </div>

      <Section title="1. Paste the client email">
        <textarea
          className={`${inputCls} min-h-48 font-mono text-xs`}
          value={rawText}
          onChange={(e) => setRawText(e.target.value)}
          placeholder="Paste the client's email describing the documents to digitize…"
        />
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="rounded-md bg-sky-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-sky-700 disabled:opacity-50"
            onClick={runParse}
            disabled={loading}
          >
            {loading ? 'Parsing…' : 'Parse scope'}
          </button>
          {SAMPLE_EMAILS.map((s) => (
            <button
              key={s.label}
              type="button"
              className="rounded-md border border-slate-300 px-2.5 py-1.5 text-xs text-slate-600 hover:bg-slate-50"
              onClick={() => {
                setRawText(s.text)
                setScope(null)
                setParser(null)
                setError('')
              }}
            >
              Load sample: {s.label}
            </button>
          ))}
        </div>
      </Section>

      {error ? <ErrorBox message={error} /> : null}

      {scope ? (
        <>
          <Section title="2. Review request header">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="text-sm text-slate-600">
                Client
                <input className={`${inputCls} mt-1`} value={client} onChange={(e) => setClient(e.target.value)} />
              </label>
              <label className="text-sm text-slate-600">
                Title
                <input className={`${inputCls} mt-1`} value={title} onChange={(e) => setTitle(e.target.value)} />
              </label>
            </div>
            {scope.summary ? <p className="mt-3 text-sm text-slate-600">{scope.summary}</p> : null}
          </Section>

          <Section title={`3. Scope — ${scope.documents.length} document${scope.documents.length === 1 ? '' : 's'}`}>
            <ScopeEditor docs={scope.documents} onChange={(documents) => setScope({ ...scope, documents })} />
          </Section>

          <Section title={`4. Missing information — ${scope.missing_info.length} question${scope.missing_info.length === 1 ? '' : 's'}`}>
            {scope.missing_info.length === 0 ? (
              <p className="text-sm text-slate-500">Nothing flagged — scope looks complete.</p>
            ) : (
              <ul className="space-y-2">
                {scope.missing_info.map((m, i) => (
                  <li key={i} className="rounded-md border border-slate-200 p-3 text-sm">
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

          {(scope.assumptions.length > 0 || scope.risks.length > 0) && (
            <Section title="5. Assumptions & risks">
              {scope.assumptions.length > 0 ? (
                <div>
                  <div className="text-xs font-semibold uppercase text-slate-500">Assumptions</div>
                  <ul className="mt-1 list-disc pl-5 text-sm text-slate-600">
                    {scope.assumptions.map((a, i) => (
                      <li key={i}>{a}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {scope.risks.length > 0 ? (
                <div className="mt-3">
                  <div className="text-xs font-semibold uppercase text-slate-500">Risks</div>
                  <ul className="mt-1 list-disc pl-5 text-sm text-slate-600">
                    {scope.risks.map((r, i) => (
                      <li key={i}>{r}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </Section>
          )}

          <div className="flex items-center justify-end gap-3">
            {scope.documents.length === 0 ? (
              <span className="text-xs text-amber-600">Add at least one document before saving.</span>
            ) : null}
            <button
              type="button"
              className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
              onClick={save}
              disabled={saving || scope.documents.length === 0}
            >
              {saving ? 'Saving…' : 'Save request & open detail'}
            </button>
          </div>
        </>
      ) : null}
    </div>
  )
}
