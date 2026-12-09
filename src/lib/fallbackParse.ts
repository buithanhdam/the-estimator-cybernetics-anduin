import type { DocType, Feature, ParsedScope, ScopeDocument, Tier } from '../types'

const DOC_KEYWORDS: Array<[RegExp, DocType]> = [
  [/subscription|sub agreement|sub doc/i, 'subscription_agreement'],
  [/lpa|limited partnership agreement/i, 'lpa'],
  [/side letter/i, 'side_letter'],
  [/capital call/i, 'capital_call_notice'],
  [/aml|kyc|anti.?money/i, 'aml_kyc_form'],
]

const FEATURE_KEYWORDS: Array<[RegExp, Feature]> = [
  [/table/i, 'tables'],
  [/calculat/i, 'calculations'],
  [/jurisdiction/i, 'multi_jurisdiction'],
  [/signature|wet.?ink/i, 'wet_signature'],
  [/spanish|french|german|vietnamese|translation|non.?english/i, 'non_english'],
  [/mfn|clause|conditional|logic|waterfall/i, 'conditional_logic'],
]

function detectType(line: string): DocType {
  for (const [re, type] of DOC_KEYWORDS) if (re.test(line)) return type
  return 'other'
}

function detectPages(line: string): number | null {
  const m = line.match(/~?\s*(\d+)\s*(?:-\s*\d+\s*)?pages?/i)
  return m ? Number.parseInt(m[1], 10) : null
}

function detectFeatures(line: string): Feature[] {
  const out: Feature[] = []
  for (const [re, f] of FEATURE_KEYWORDS) if (re.test(line)) out.push(f)
  return out
}

function detectTier(line: string, pages: number | null): Tier {
  if (/waterfall|amendment|multi.?jurisdiction|very complex/i.test(line) || (pages != null && pages > 60)) return 'very_complex'
  if (/complex|translation|non.?english|calculat/i.test(line) || (pages != null && pages > 30)) return 'complex'
  if (/simple|template/i.test(line)) return 'simple'
  return 'standard'
}

export function heuristicParse(rawText: string): ParsedScope {
  const lines = rawText.split(/\r?\n/).map((l) => l.trim())
  const bulletLines = lines.filter((l) => /^[-*•]\s+/.test(l) || /^\d+[.)]\s+/.test(l))
  const fromMatch = rawText.match(/from:\s*([^\r\n<]+)/i)
  const client = fromMatch ? fromMatch[1].trim() : undefined

  const documents: ScopeDocument[] = bulletLines.map((line) => {
    const name = line.replace(/^[-*•]\s+/, '').replace(/^\d+[.)]\s+/, '').slice(0, 90)
    const pages = detectPages(line)
    return {
      name,
      doc_type: detectType(line),
      page_count: pages,
      field_count: null,
      tier: detectTier(line, pages),
      features: detectFeatures(line),
      notes: 'Parsed heuristically — review counts and complexity before estimating',
    }
  })

  const missing_info = documents
    .filter((d) => d.page_count == null)
    .map((d) => ({
      question: `How many pages is "${d.name}"?`,
      why_it_matters: 'Page count directly drives the effort estimate',
      blocking: false,
    }))
  if (documents.length === 0) {
    missing_info.push({
      question: 'Which documents should be digitized? Please list each one.',
      why_it_matters: 'No document list was detected in the text',
      blocking: true,
    })
  }

  return {
    client,
    title: documents.length > 0 ? `${documents.length} document${documents.length > 1 ? 's' : ''} for digitization` : 'New digitization request',
    summary: 'Scope extracted with the built-in heuristic parser (no AI response available). Review counts and complexity before estimating.',
    documents,
    missing_info,
    assumptions: ['Counts inferred from email text only — confirm with the client', 'Standard digitization workflow template applies'],
    risks: ['Heuristic parse may miss documents or special requirements'],
  }
}
