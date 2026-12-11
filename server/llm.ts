import { normalizeScope } from '../src/lib/scope.ts'
import { DOC_TYPES, FEATURES, TIERS } from '../src/types.ts'
import type { ParsedScope } from '../src/types.ts'

function getLlmConfig() {
  const apiKey = (process.env.LLM_API_KEY || process.env.VITE_LLM_API_KEY || '').trim()
  const baseUrl = (process.env.LLM_BASE_URL || process.env.VITE_LLM_BASE_URL || 'https://api.z.ai/api/paas/v4')
    .trim()
    .replace(/\/+$/, '')
  const model = (process.env.LLM_MODEL || process.env.VITE_LLM_MODEL || 'glm-5.3-flash').trim()
  return { apiKey, baseUrl, model }
}

export const isLlmConfigured = () => getLlmConfig().apiKey.length > 0

const SYSTEM_PROMPT = `You are a scoping assistant for a fund-document digitization team. Read the client email below and return STRICT JSON only (no markdown fences, no explanations) with exactly this shape:
{
  "client": "company or sender name if identifiable, else empty string",
  "title": "short request title",
  "summary": "2-3 sentence summary of what the client wants",
  "documents": [
    {
      "name": "document name",
      "doc_type": "one of ${DOC_TYPES.join('|')}",
      "page_count": integer or null,
      "field_count": integer or null,
      "tier": "one of ${TIERS.join('|')}",
      "features": ["subset of: ${FEATURES.join(', ')}"],
      "notes": "anything noteworthy, else empty string"
    }
  ],
  "missing_info": [
    { "question": "question to send back to the client", "why_it_matters": "why the answer changes the estimate", "blocking": boolean }
  ],
  "assumptions": ["assumption made while scoping"],
  "risks": ["risk to flag"]
}
Rules:
- List every distinct document or document group mentioned in the email.
- Infer page_count/field_count only if stated or safely derivable from the text; otherwise null.
- tier guidance: simple = short plain form; standard = typical agreement; complex = large, tables, calculations, translations; very_complex = 60+ pages, waterfall logic, heavy amendments.
- missing_info must cover anything needed to quote confidently (missing counts, signature mode, entity names, jurisdictions).
- Return JSON only.`

function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i)
  const candidate = fenced ? fenced[1] : text
  const start = candidate.indexOf('{')
  const end = candidate.lastIndexOf('}')
  if (start === -1 || end <= start) throw new Error('LLM response did not contain JSON')
  return JSON.parse(candidate.slice(start, end + 1))
}

export async function parseIntakeWithLlm(rawText: string): Promise<ParsedScope> {
  const { apiKey, baseUrl, model } = getLlmConfig()
  if (!apiKey) throw new Error('LLM not configured (LLM_API_KEY missing)')
  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      model,
      temperature: 0.2,
      reasoning_effort: 'low',
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: rawText },
      ],
    }),
    signal: AbortSignal.timeout(120000),
  })
  if (!res.ok) {
    const body = await res.text().catch(() => '')
    throw new Error(`LLM request failed (${res.status}): ${body.slice(0, 200)}`)
  }
  const data = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> }
  const content = data.choices?.[0]?.message?.content ?? ''
  if (!content) throw new Error('LLM returned an empty response')
  return normalizeScope(extractJson(content))
}
