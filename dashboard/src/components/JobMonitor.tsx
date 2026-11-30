import { useEffect, useRef, useState, type FocusEvent } from 'react';
import { AlertTriangle, Check, Copy, RefreshCw, X } from 'lucide-react';
import type { Job } from '../types';
import { cancelJob, fetchJob } from '../lib/api';

const TERMINAL = new Set(['succeeded', 'failed', 'cancelled']);

function resultLine(job: Job): string {
  const result = job.result || {};
  if (job.type === 'liveness') {
    const active = Number(result.active || 0);
    const expired = Number(result.expired || 0);
    const uncertain = Number(result.uncertain || 0);
    return `${active} active · ${expired} expired · ${uncertain} uncertain`;
  }
  if (job.type === 'package') {
    const generated = Number(result.generated || 0);
    const failed = Number(result.failed || 0);
    const items = Array.isArray(result.results) ? (result.results as Array<Record<string, unknown>>) : [];
    const cvOnly = items.filter((item) => item.coverLetterMissing).length;
    return `${generated} generated${cvOnly ? ` · ${cvOnly} CV-only` : ''}${failed ? ` · ${failed} failed` : ''}`;
  }
  if (job.type === 'scan') {
    const count = result.newRoles;
    return count === null || count === undefined
      ? 'scan complete'
      : `${count} new role${count === 1 ? '' : 's'}`;
  }
  if (job.type === 'workflow') {
    const phase = String(result.phase || 'workflow');
    const runId = String(result.runId || '');
    const exit = result.exitCode === undefined ? '' : ` · exit ${result.exitCode}`;
    return `${phase}${runId ? ` · ${runId}` : ''}${exit}`;
  }
  return '';
}

export default function JobMonitor({
  jobId,
  onFinished,
  onDismiss,
  onToast,
  autoDismissMs = 5000,
}: {
  jobId: string;
  onFinished: (job: Job) => void;
  onDismiss: () => void;
  onToast: (message: string, tone?: 'info' | 'ok' | 'error') => void;
  autoDismissMs?: number;
}) {
  const [job, setJob] = useState<Job | null>(null);
  const [error, setError] = useState('');
  const [showLogs, setShowLogs] = useState(false);
  const [hold, setHold] = useState(false);
  const finishedFor = useRef<string | null>(null);
  const onDismissRef = useRef(onDismiss);
  onDismissRef.current = onDismiss;

  useEffect(() => {
    let cancelled = false;
    let timer = 0;

    const poll = async () => {
      try {
        const result = await fetchJob(jobId);
        if (cancelled) return;
        setJob(result.job);
        setError('');
        if (TERMINAL.has(result.job.status) && finishedFor.current !== result.job.id) {
          finishedFor.current = result.job.id;
          onFinished(result.job);
        }
        if (!cancelled && !TERMINAL.has(result.job.status)) {
          timer = window.setTimeout(poll, 1200);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Job status unavailable');
          timer = window.setTimeout(poll, 4000);
        }
      }
    };

    void poll();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
    // job.status is intentionally not a dependency: the interval is managed
    // inside and stops only when the component unmounts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobId, onFinished]);

  // A completed job is a transient confirmation, not a permanent panel.
  // Failures and cancellations stay put: they need the user's attention.
  // Hover or keyboard focus pauses the countdown so logs stay readable.
  useEffect(() => {
    if (!job || job.status !== 'succeeded' || hold) return;
    const timer = window.setTimeout(() => onDismissRef.current(), autoDismissMs);
    return () => window.clearTimeout(timer);
  }, [job?.id, job?.status, hold, autoDismissMs]);

  const pauseOnHover = {
    onMouseEnter: () => setHold(true),
    onMouseLeave: () => setHold(false),
    onFocus: () => setHold(true),
    onBlur: (event: FocusEvent<HTMLDivElement>) => {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setHold(false);
    },
  };

  if (!job) {
    return (
      <div className="jobmon" role="status" aria-live="polite" {...pauseOnHover}>
        <div className="jobmon__head">
          <RefreshCw size={14} className="spin" />
          <b>Starting job…</b>
          <button type="button" className="icon-btn" onClick={onDismiss} aria-label="Dismiss job">
            <X size={14} />
          </button>
        </div>
        <div className="jobmon__sub">{error || 'Waiting for the job to register.'}</div>
      </div>
    );
  }

  const percent =
    job.progress.total > 0
      ? Math.min(100, Math.round((job.progress.done / job.progress.total) * 100))
      : job.status === 'succeeded'
        ? 100
        : 6;

  const copyDiagnostics = async () => {
    const text = [
      `job: ${job.id}`,
      `type: ${job.type}`,
      `status: ${job.status}`,
      `progress: ${job.progress.label}`,
      job.error ? `error: ${job.error.code} — ${job.error.message}` : '',
      job.error?.hint ? `hint: ${job.error.hint}` : '',
      ...job.logs.slice(-12).map((entry) => `${entry.ts} ${entry.level} ${entry.message}`),
    ]
      .filter(Boolean)
      .join('\n');
    try {
      await navigator.clipboard.writeText(text);
      onToast('Job diagnostics copied', 'ok');
    } catch {
      onToast('Could not copy job diagnostics', 'error');
    }
  };

  const tone =
    job.status === 'failed' ? 'jobmon--error' : job.status === 'succeeded' ? 'jobmon--ok' : '';

  return (
    <div className={`jobmon ${tone}`} role="status" aria-live="polite" {...pauseOnHover}>
      <div className="jobmon__head">
        {job.status === 'failed' ? (
          <AlertTriangle size={14} color="#e5566f" />
        ) : job.status === 'running' ? (
          <RefreshCw size={14} className="spin" />
        ) : (
          <Check size={14} color="#5fc39c" />
        )}
        <b>{job.title}</b>
        <button type="button" className="icon-btn" onClick={onDismiss} aria-label="Dismiss job">
          <X size={14} />
        </button>
      </div>

      <div className="jobmon__progress" aria-hidden="true">
        <i style={{ width: `${percent}%` }} />
      </div>
      <div className="jobmon__sub">
        {job.progress.label}
        {job.progress.total ? ` · ${job.progress.done}/${job.progress.total}` : ''}
      </div>

      {job.status === 'succeeded' ? <div className="jobmon__result">{resultLine(job)}</div> : null}

      {job.error ? (
        <div className="jobmon__error">
          <b>{job.error.code}</b>
          <span>{job.error.message}</span>
          <small>{job.error.hint}</small>
          <code>{job.id}</code>
        </div>
      ) : null}

      <div className="jobmon__foot">
        <button
          type="button"
          className="btn btn--sm btn--ghost"
          onClick={() => setShowLogs((value) => !value)}
        >
          {showLogs ? 'Hide log' : `Log (${job.logs.length})`}
        </button>
        <button type="button" className="btn btn--sm btn--ghost" onClick={copyDiagnostics}>
          <Copy size={12} /> Copy diagnostics
        </button>
        {job.status === 'running' || job.status === 'queued' ? (
          <button
            type="button"
            className="btn btn--sm btn--ghost"
            onClick={() =>
              void cancelJob(job.id)
                .then((result) => setJob(result.job))
                .catch((err) => onToast(err instanceof Error ? err.message : 'Cancel failed', 'error'))
            }
          >
            Cancel
          </button>
        ) : null}
      </div>

      {showLogs ? (
        <div className="jobmon__logs">
          {job.logs.length ? (
            job.logs
              .slice(-10)
              .reverse()
              .map((entry, index) => (
                <div key={`${entry.ts}-${index}`} className={`joblog joblog--${entry.level}`}>
                  <span>{entry.ts.slice(11, 19)}</span>
                  <span>{entry.message}</span>
                </div>
              ))
          ) : (
            <span className="jobmon__sub">No log lines yet.</span>
          )}
        </div>
      ) : null}
    </div>
  );
}
