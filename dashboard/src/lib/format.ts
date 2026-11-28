import type { Posting, ScoreBand } from '../types';

export const BAND_LABEL: Record<ScoreBand, string> = {
  apply: 'Apply',
  consider: 'Consider',
  pass: 'Pass',
  unscored: 'Not scored',
};

export function scoreText(posting: Posting): string {
  if (posting.score !== null) return posting.score.toFixed(1);
  if (posting.prescore !== null) return posting.prescore.toFixed(1);
  return '—';
}

export function scoreCaption(posting: Posting): string {
  if (posting.score !== null) return BAND_LABEL[posting.band];
  if (posting.prescore !== null) return 'pre-score';
  return 'no score';
}

export function ageText(days: number | null): string {
  if (days === null) return '—';
  if (days <= 0) return 'today';
  if (days === 1) return '1 day';
  if (days < 30) return `${days} days`;
  if (days < 60) return '1 month';
  return `${Math.round(days / 30)} months`;
}

export function shortAge(days: number | null): string {
  if (days === null) return '—';
  if (days <= 0) return '0d';
  if (days < 60) return `${days}d`;
  return `${Math.round(days / 30)}mo`;
}

export function isoDate(value: string | null): string {
  if (!value) return '—';
  return value.slice(0, 10);
}

export function quietDays(posting: Posting): number | null {
  if (!posting.appliedDate) return null;
  const start = Date.parse(`${posting.appliedDate}T00:00:00Z`);
  const end = Date.parse(`${new Date().toISOString().slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(start) || Number.isNaN(end)) return null;
  return Math.max(0, Math.round((end - start) / 86_400_000));
}

export function isSent(posting: Posting): boolean {
  return ['Applied', 'Responded', 'Interview', 'Offer', 'Rejected'].includes(posting.status || '');
}

export function isOpen(posting: Posting): boolean {
  return !['Rejected', 'Discarded', 'SKIP', 'Offer'].includes(posting.status || '');
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Editorial truncation for dense rows; the detail panel holds the full value. */
export function clampText(value: string, limit = 54): string {
  const text = String(value || '').replace(/\s+/g, ' ').trim();
  return text.length > limit ? `${text.slice(0, limit - 1).trimEnd()}…` : text;
}
