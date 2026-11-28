import { useCallback, useEffect, useState } from 'react';
import { Copy, Download, RefreshCw } from 'lucide-react';
import type { DebugInfo } from '../types';
import { debugBundle, fetchDebug } from '../lib/api';

export default function Diagnostics({
  onToast,
}: {
  onToast: (message: string, tone?: 'info' | 'ok' | 'error') => void;
}) {
  const [debug, setDebug] = useState<DebugInfo | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setDebug(await fetchDebug());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Diagnostics unavailable');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const copyBundle = async () => {
    try {
      const text = await debugBundle();
      await navigator.clipboard.writeText(text);
      onToast('Debug bundle copied — paste it into the agent', 'ok');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not copy the debug bundle', 'error');
    }
  };

  const downloadBundle = async () => {
    try {
      const text = await debugBundle();
      const url = URL.createObjectURL(new Blob([text], { type: 'text/markdown' }));
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = 'career-ops-dashboard-debug.md';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not download the bundle', 'error');
    }
  };

  const errors = debug?.logs.filter((entry) => entry.level === 'error').slice(0, 3) || [];

  return (
    <section className="panel panel--wide">
      <div className="panel__head">
        <h2>Diagnostics for the agent</h2>
        <span>{debug ? `request ${debug.requestId || '—'}` : 'reading /api/debug'}</span>
      </div>

      {error ? <div className="notice notice--error">{error}</div> : null}

      <div className="debug-grid">
        <div>
          <div className="country-row">
            <span>API</span>
            <span>
              {debug ? `${debug.app.name} ${debug.app.version} · Node ${debug.app.node}` : '—'}
            </span>
          </div>
          <div className="country-row">
            <span>Auth</span>
            <span>{debug?.app.auth || '—'}</span>
          </div>
          <div className="country-row">
            <span>Logs</span>
            <span>{debug?.paths.logsDir || '—'}</span>
          </div>
          <div className="country-row">
            <span>Jobs on record</span>
            <span>{debug?.jobs.length ?? '—'}</span>
          </div>
          <div className="country-row">
            <span>Postings / liveness</span>
            <span>
              {debug?.counts?.tracked ?? '—'} / {debug?.liveness.total ?? 0} checked
            </span>
          </div>
        </div>

        <div>
          <div className="section-title" style={{ marginTop: 0 }}>
            <span>Latest jobs</span>
            <span>{debug ? `${debug.jobs.length} shown` : ''}</span>
          </div>
          {debug?.jobs.length ? (
            debug.jobs.slice(0, 4).map((job) => (
              <div className="debug-job" key={job.id}>
                <span className={`debug-dot debug-dot--${job.status}`} />
                <span>{job.title}</span>
                <code>{job.status}</code>
              </div>
            ))
          ) : (
            <p className="drawer__empty">No background jobs yet.</p>
          )}
        </div>
      </div>

      {debug?.hints.length ? (
        <div className="debug-hints">
          {debug.hints.map((hint) => (
            <div key={hint}>· {hint}</div>
          ))}
        </div>
      ) : null}

      {errors.length ? (
        <div className="debug-errors">
          <div className="section-title">
            <span>Recent errors</span>
            <span>newest first</span>
          </div>
          {errors.map((entry, index) => (
            <div className="debug-err" key={index}>
              <b>{String(entry.code || entry.event || 'error')}</b>
              <span>{String(entry.message || '')}</span>
              <code>{String(entry.requestId || '')}</code>
            </div>
          ))}
        </div>
      ) : null}

      <div className="debug-actions">
        <button type="button" className="btn btn--sm" onClick={() => void load()} disabled={loading}>
          <RefreshCw size={12} className={loading ? 'spin' : undefined} /> Refresh diagnostics
        </button>
        <button type="button" className="btn btn--sm" onClick={() => void copyBundle()}>
          <Copy size={12} /> Copy AI debug bundle
        </button>
        <button type="button" className="btn btn--sm" onClick={() => void downloadBundle()}>
          <Download size={12} /> Download bundle
        </button>
      </div>
    </section>
  );
}
