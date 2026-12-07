export const DOC_TYPES = [
  'subscription_agreement',
  'lpa',
  'side_letter',
  'capital_call_notice',
  'aml_kyc_form',
  'other',
] as const
export type DocType = (typeof DOC_TYPES)[number]

export const TIERS = ['simple', 'standard', 'complex', 'very_complex'] as const
export type Tier = (typeof TIERS)[number]

export const FEATURES = [
  'tables',
  'conditional_logic',
  'multi_jurisdiction',
  'wet_signature',
  'calculations',
  'non_english',
] as const
export type Feature = (typeof FEATURES)[number]

export const STATUSES = ['new', 'scoped', 'estimated', 'in_progress', 'completed'] as const
export type Status = (typeof STATUSES)[number]

export type Confidence = 'high' | 'medium' | 'low'

export const DOC_TYPE_LABELS: Record<DocType, string> = {
  subscription_agreement: 'Subscription agreement',
  lpa: 'LPA / governing doc',
  side_letter: 'Side letter',
  capital_call_notice: 'Capital call notice',
  aml_kyc_form: 'AML / KYC form',
  other: 'Other document',
}

export const FEATURE_LABELS: Record<Feature, string> = {
  tables: 'Tables',
  conditional_logic: 'Conditional logic',
  multi_jurisdiction: 'Multi-jurisdiction',
  wet_signature: 'Wet signature',
  calculations: 'Calculations',
  non_english: 'Non-English',
}

export interface ScopeDocument {
  name: string
  doc_type: DocType
  page_count: number | null
  field_count: number | null
  tier: Tier
  features: Feature[]
  notes?: string
}

export interface MissingItem {
  question: string
  why_it_matters?: string
  blocking?: boolean
}

export interface ParsedScope {
  client?: string
  title?: string
  summary?: string
  documents: ScopeDocument[]
  missing_info: MissingItem[]
  assumptions: string[]
  risks: string[]
}

export interface EstimateLineItem {
  document_name: string
  doc_type: DocType
  tier: Tier
  naive_hours: number
  calibrated_hours: number
  breakdown: string[]
}

export interface RequestRow {
  id: string
  client_name: string
  title: string
  raw_text: string
  summary: string
  status: Status
  assumptions: string[]
  risks: string[]
  week: number | null
  received_at: string
  created_at: string
}

export interface DocumentRow extends ScopeDocument {
  id: string
  request_id: string
}

export interface MissingItemRow extends MissingItem {
  id: string
  request_id: string
}

export interface EstimateRow {
  id: string
  request_id: string
  version: number
  rubric_version: string
  calibrated: boolean
  factor_snapshot: Record<string, number>
  line_items: EstimateLineItem[]
  total_hours: number
  confidence: Confidence
  created_at: string
}

export interface ActualItem {
  document_name: string
  doc_type: DocType
  hours: number
}

export interface ActualRow {
  id: string
  request_id: string
  items: ActualItem[]
  total_hours: number
  completed_at: string
  notes: string
}

export interface CreateRequestInput {
  client_name: string
  title: string
  raw_text: string
  summary: string
  assumptions: string[]
  risks: string[]
  documents: ScopeDocument[]
  missing_info: MissingItem[]
  week?: number | null
}
