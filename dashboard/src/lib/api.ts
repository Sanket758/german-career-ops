/**
 * Typed client for the dashboard API. Failures throw so the screen can say
 * what failed instead of quietly rendering demo data.
 */

import type {
  BulkStatusResult,
  CanonicalStatus,
  DebugInfo,
  Job,
  Meta,
  Posting,
  Profile,
  RevealResult,
  ScanResponse,
} from '../types';

export class ApiError extends Error {
  code?: string;
  hint?: string;
  requestId?: string;
  details?: unknown;

  constructor(message: string, init: Partial<ApiError> = {}) {
    super(message);
    this.name = 'ApiError';
    this.code = init.code;
    this.hint = init.hint;
    this.requestId = init.requestId;
    this.details = init.details;
  }
}

export function describeError(err: unknown): string {
  if (err instanceof ApiError) {
    const parts = [err.message];
    if (err.hint) parts.push(err.hint);
    if (err.requestId) parts.push(`request ${err.requestId}`);
    return parts.join(' · ');
  }
  return err instanceof Error ? err.message : 'Something went wrong';
}

const envUrl = import.meta.env.VITE_DASHBOARD_API_URL as string | undefined;
// Production is served by the API itself, and the Vite dev server proxies
// /api to the API (see vite.config.ts), so both use the page's own origin.
// Set VITE_DASHBOARD_API_URL only when the API is on a different host.
export const BASE_URL = (envUrl || '').replace(/\/$/, '');

const API_TOKEN =
  (import.meta.env.VITE_DASHBOARD_API_TOKEN as string | undefined) ||
  (typeof localStorage !== 'undefined' ? localStorage.getItem('dashboard-api-token') : '') ||
  '';

function headers(extra?: HeadersInit): Headers {
  const out = new Headers(extra);
  if (API_TOKEN) out.set('X-Dashboard-Token', API_TOKEN);
  return out;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${BASE_URL}${path}`, { ...init, headers: headers(init?.headers) });
  } catch {
    throw new ApiError(
      'The dashboard API is unreachable. Start it with `npm --prefix dashboard run dev:all`.',
      { code: 'API_UNREACHABLE', hint: 'Check that the API port is free and the terminal shows no startup error.' },
    );
  }
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    const message =
      (body && typeof body.error === 'string' && body.error) || `Request failed (${response.status})`;
    throw new ApiError(message, {
      code: body?.code,
      hint: body?.hint,
      requestId: body?.requestId || response.headers.get('X-Request-Id') || undefined,
      details: body?.details,
    });
  }
  return body as T;
}

export interface PostingsPayload {
  postings: Posting[];
  meta: Meta;
}

export function fetchPostings(): Promise<PostingsPayload> {
  return request<PostingsPayload>('/api/postings');
}

export function fetchProfile(): Promise<Profile> {
  return request<Profile>('/api/profile');
}

export function fetchScans(): Promise<ScanResponse> {
  return request<ScanResponse>('/api/scans');
}

export function setPostingStatus(
  id: string,
  status: CanonicalStatus,
  reason?: string,
): Promise<{ success: boolean; trackerId: string; created: boolean; posting: Posting; meta: Meta }> {
  return request(`/api/postings/${encodeURIComponent(id)}/status`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status, reason: reason || '' }),
  });
}

export function setPostingNotes(
  id: string,
  notes: string,
): Promise<{ success: boolean; trackerId: string; created: boolean }> {
  return request(`/api/postings/${encodeURIComponent(id)}/notes`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ notes }),
  });
}

export function fetchDocument(
  id: string,
  type: 'report' | 'jd',
): Promise<{ type: string; path: string; markdown: string }> {
  return request(`/api/postings/${encodeURIComponent(id)}/document?type=${type}`);
}

export function revealPath(
  id: string,
  target: 'report' | 'jd' | 'output' | 'file',
  filename?: string,
): Promise<RevealResult> {
  return request(`/api/postings/${encodeURIComponent(id)}/reveal`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ target, filename }),
  });
}

export function triggerScan(): Promise<{ status: string; message: string }> {
  return request('/api/scan', { method: 'POST' });
}

export function startWorkflow(input: {
  phase: string;
  runId: string;
  dryRun: boolean;
}): Promise<{ job: Job; message: string }> {
  return request('/api/workflow', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export function bulkSetStatus(
  ids: string[],
  status: CanonicalStatus,
  reason?: string,
): Promise<BulkStatusResult> {
  return request('/api/postings/bulk/status', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ids, status, reason: reason || '' }),
  });
}

export function startLiveness(
  ids: string[],
): Promise<{ job: Job; skipped: number; message: string }> {
  return request('/api/liveness', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ids }),
  });
}

export function checkPostingLiveness(
  id: string,
): Promise<{ job: Job; message: string }> {
  return request(`/api/postings/${encodeURIComponent(id)}/liveness`, { method: 'POST' });
}

export function generatePackages(
  ids: string[],
): Promise<{ job: Job; message: string }> {
  return request('/api/packages', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ids }),
  });
}

export function generatePostingPackage(
  id: string,
): Promise<{ job: Job; message: string }> {
  return request(`/api/postings/${encodeURIComponent(id)}/package`, { method: 'POST' });
}

export function fetchJob(id: string): Promise<{ job: Job }> {
  return request(`/api/jobs/${encodeURIComponent(id)}`);
}

export function cancelJob(id: string): Promise<{ job: Job }> {
  return request(`/api/jobs/${encodeURIComponent(id)}/cancel`, { method: 'POST' });
}

export function fetchDebug(): Promise<DebugInfo> {
  return request('/api/debug');
}

export function debugBundle(): Promise<string> {
  return fetch(`${BASE_URL}/api/debug/bundle`, { headers: headers() }).then(async (response) => {
    if (!response.ok) throw new ApiError(`Debug bundle failed (${response.status})`);
    return response.text();
  });
}

export function debugBundleUrl(): string {
  return `${BASE_URL}/api/debug/bundle?download=1`;
}

export function artifactUrl(path: string): string {
  if (!path) return '';
  if (/^https?:\/\//i.test(path)) return path;
  return `${BASE_URL}/${String(path).replace(/^\/+/, '')}`;
}
