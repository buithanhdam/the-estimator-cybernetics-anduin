import { apiFetch } from './auth'
import { config } from './config'
import type { ParsedScope } from '../types'

export const isLlmConfigured = () => config.llmReady

export interface ParseIntakeResult {
  scope: ParsedScope
  parser: 'ai' | 'heuristic'
  warning?: string
}

export async function parseIntakeScope(rawText: string): Promise<ParseIntakeResult> {
  return apiFetch<ParseIntakeResult>('/api/intake/parse', {
    method: 'POST',
    body: JSON.stringify({ rawText }),
  })
}
