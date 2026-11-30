/** Canonical tracker statuses (templates/states.yml). */
export type CanonicalStatus =
  | 'Evaluated'
  | 'Applied'
  | 'Responded'
  | 'Interview'
  | 'Offer'
  | 'Rejected'
  | 'Discarded'
  | 'SKIP';

export type ScoreBand = 'apply' | 'consider' | 'pass' | 'unscored';

export type LivenessStatus = 'active' | 'expired' | 'uncertain';

export interface LivenessEntry {
  status: LivenessStatus;
  reason: string;
  httpStatus: number;
  finalUrl: string;
  checkedAt: string;
}

export interface JobProgress {
  done: number;
  total: number;
  label: string;
}

export interface JobLogEntry {
  ts: string;
  level: 'debug' | 'info' | 'warn' | 'error';
  message: string;
  [key: string]: unknown;
}

export interface JobError {
  code: string;
  message: string;
  hint: string;
  details?: unknown;
  stack?: string;
}

export interface Job {
  id: string;
  type: 'liveness' | 'package' | string;
  title: string;
  status: 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled';
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  progress: JobProgress;
  cancelRequested: boolean;
  result: Record<string, unknown> | null;
  error: JobError | null;
  logs: JobLogEntry[];
}

export interface BulkStatusResult {
  success: boolean;
  status: CanonicalStatus;
  updated: number;
  failed: number;
  missing: string[];
  results: Array<{
    id: string;
    company: string;
    role: string;
    ok: boolean;
    trackerId?: string;
    created?: boolean;
    error?: string;
    code?: string;
  }>;
  postings: Posting[];
  meta: Meta;
}

export interface DebugInfo {
  ok: boolean;
  requestId: string | null;
  generatedAt: string;
  app: {
    name: string;
    version: string;
    node: string;
    uptimeSec: number;
    port: number;
    auth: string;
    trackerOverride: boolean;
  };
  paths: Record<string, string>;
  files: Record<string, { path: string; exists: boolean; size?: number; modified?: string }>;
  counts: Meta['counts'] | null;
  liveness: {
    total: number;
    active: number;
    expired: number;
    uncertain: number;
    lastCheckedAt: string | null;
    file: string;
  };
  jobs: Job[];
  logs: Array<Record<string, unknown>>;
  hints: string[];
  buildError: JobError | null;
  features: Record<string, boolean>;
}

export interface PackageFile {
  filename: string;
  path: string;
  displayPath: string;
  url: string;
  size: number;
  modified: string;
}

export interface PrescoreRow {
  dimension: string;
  score: string;
  confidence: string;
  evidence: string;
}

export interface DuplicateReport {
  reportNumber: number;
  reportFile: string;
  reportPath: string;
  date: string;
  score: number | null;
}

export interface Posting {
  id: string;
  origin: 'report' | 'scan' | 'tracker';
  reportNumber: number | null;
  reportFile: string;
  reportPath: string;
  duplicateReports: DuplicateReport[];
  company: string;
  role: string;
  score: number | null;
  sortScore: number;
  scoreNote: string;
  band: ScoreBand;
  prescore: number | null;
  prescoreBand: string | null;
  prescoreRows: PrescoreRow[];
  archetype: string;
  date: string;
  location: string;
  seniority: string;
  domain: string;
  function: string;
  teamSize: string;
  tldr: string;
  legitimacy: string;
  confidence: string;
  confidenceGaps: string[];
  workAuth: string;
  blueCardEligible: boolean;
  gaps: string[];
  keywords: string[];
  url: string;
  pdf: string;
  status: CanonicalStatus | null;
  trackerId: string | null;
  notes: string;
  appliedDate: string | null;
  ageDays: number | null;
  postedDate: string;
  provider: string;
  hasReport: boolean;
  jdPath: string;
  packageFiles: PackageFile[];
  reportAvailable: boolean;
  jdAvailable: boolean;
  liveness: LivenessEntry | null;
  livenessAgeDays: number | null;
}

export interface ScanMeta {
  date: string;
  file: string;
  discovered: number;
  providers: Record<string, number>;
}

export interface Meta {
  generatedAt: string;
  today: string;
  counts: {
    evaluated: number;
    scanned: number;
    apply: number;
    consider: number;
    pass: number;
    untriaged: number;
    tracked: number;
    sent: number;
    responded: number;
    interviews: number;
    offers: number;
    responseRate: number | null;
  };
  latestScan: ScanMeta | null;
  scans: ScanMeta[];
  outputFolder: string;
  reportsFolder: string;
}

export interface Profile {
  candidate?: {
    full_name?: string;
    email?: string;
    phone?: string;
    location?: string;
    linkedin?: string;
    github?: string;
  };
  target_roles?: {
    declared_primary?: string;
    declared_secondary?: string[];
    primary?: string[];
    declared_avoid?: string[];
  };
  compensation?: { target_range?: string; currency?: string; minimum?: string };
  location?: { country?: string; city?: string; timezone?: string; visa_status?: string };
  languages?: Array<{ language?: string; level?: string }>;
  [key: string]: unknown;
}

export interface ScanResponse {
  scans: ScanMeta[];
  latestScan: ScanMeta | null;
  history: {
    total: number;
    byStatus: Record<string, number>;
    recent: Array<Record<string, string>>;
  };
}

export interface RevealResult {
  ok: boolean;
  path: string;
  message: string;
}
