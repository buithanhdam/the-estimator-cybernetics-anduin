import { apiFetch } from './auth'
import { config } from './config'
import type {
  ActualItem,
  ActualRow,
  Confidence,
  CreateRequestInput,
  DocumentRow,
  EstimateLineItem,
  EstimateRow,
  MissingItemRow,
  RequestRow,
  ScopeDocument,
  Status,
} from '../types'

export const SCHEMA = 'estimator_aduin'

export const isDbConfigured = () => config.dbReady

export async function listRequests(): Promise<RequestRow[]> {
  return apiFetch<RequestRow[]>('/api/requests')
}

export interface RequestDetail {
  request: RequestRow
  documents: DocumentRow[]
  missing_items: MissingItemRow[]
  estimates: EstimateRow[]
  actuals: ActualRow[]
}

export async function getRequest(id: string): Promise<RequestDetail | null> {
  try {
    return await apiFetch<RequestDetail>(`/api/requests/${encodeURIComponent(id)}`)
  } catch (e) {
    if (e && typeof e === 'object' && 'status' in e && (e as { status: number }).status === 404) {
      return null
    }
    throw e
  }
}

export async function createRequest(input: CreateRequestInput): Promise<RequestRow> {
  return apiFetch<RequestRow>('/api/requests', {
    method: 'POST',
    body: JSON.stringify(input),
  })
}

export async function replaceDocuments(requestId: string, docs: ScopeDocument[]): Promise<void> {
  await apiFetch<{ ok: boolean }>(`/api/requests/${encodeURIComponent(requestId)}/documents`, {
    method: 'PUT',
    body: JSON.stringify({ documents: docs }),
  })
}

export async function setRequestStatus(requestId: string, status: Status): Promise<void> {
  await apiFetch<{ ok: boolean }>(`/api/requests/${encodeURIComponent(requestId)}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ status }),
  })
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
  return apiFetch<EstimateRow>(`/api/requests/${encodeURIComponent(requestId)}/estimates`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function addActual(requestId: string, items: ActualItem[], notes = ''): Promise<ActualRow> {
  return apiFetch<ActualRow>(`/api/requests/${encodeURIComponent(requestId)}/actuals`, {
    method: 'POST',
    body: JSON.stringify({ items, notes }),
  })
}

export async function listEstimates(): Promise<EstimateRow[]> {
  return apiFetch<EstimateRow[]>('/api/estimates')
}

export async function listActuals(): Promise<ActualRow[]> {
  return apiFetch<ActualRow[]>('/api/actuals')
}
