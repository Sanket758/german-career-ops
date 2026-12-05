import { useEffect, useState, type FormEvent } from 'react';
import { ExternalLink, Play, RefreshCw } from 'lucide-react';
import type { Meta, Posting, ScanResponse } from '../types';
import { fetchScans, startWorkflow, triggerScan } from '../lib/api';
import { shortAge } from '../lib/format';

interface Props {
  meta: Meta;
  postings: Posting[];
  onToast: (message: string, tone?: 'info' | 'ok' | 'error') => void;
  onJob: (id: string) => void;
}

const PHASES = [
  { value: 'init', label: 'init — start a run' },
  { value: 'preflight', label: 'preflight — check prerequisites' },
  { value: 'scan', label: 'scan — collect new roles' },
  { value: 'triage', label: 'triage — build the work order' },
  { value: 'liveness', label: 'liveness — check posting URLs' },
  { value: 'readiness', label: 'readiness — review the work order' },
  { value: 'status', label: 'status — show run progress' },
  { value: 'finalize', label: 'finalize — mark processed roles' },
];

export default function ScansView({ meta, postings, onToast, onJob }: Props) {
  const [data, setData] = useState<ScanResponse | null>(null);
  const [error, setError] = useState('');
  const [running, setRunning] = useState(false);
  const [phase, setPhase] = useState('init');
  const [runId, setRunId] = useState('');
  const [dryRun, setDryRun] = useState(true);
  const [startingWorkflow, setStartingWorkflow] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetchScans()
      .then((result) => {
        if (!cancelled) setData(result);
      })
      .catch((err: Error) => {
        if (!cancelled) setError(err.message);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const latest = data?.latestScan || meta.latestScan;
  // Same "still open" rule the queue's untriaged tab uses: a scan posting the
  // user has already acted on is not waiting for anything.
  const waiting = postings.filter(
    (posting) => posting.origin === 'scan' && (!posting.status || posting.status === 'Evaluated'),
  );
  const providers = latest ? Object.entries(latest.providers).sort((a, b) => b[1] - a[1]) : [];
  const providerMax = Math.max(1, ...providers.map(([, count]) => count));

  const runScan = async () => {
    setRunning(true);
    try {
      const result = await triggerScan();
      onToast(result.message, 'ok');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Scan could not start', 'error');
    } finally {
      setRunning(false);
    }
  };

  const runWorkflow = async (event: FormEvent) => {
    event.preventDefault();
    setStartingWorkflow(true);
    try {
      const result = await startWorkflow({ phase, runId, dryRun });
      onToast(result.message, 'ok');
      onJob(result.job.id);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Workflow could not start', 'error');
    } finally {
      setStartingWorkflow(false);
    }
  };

  const needsRunId = phase !== 'init';

  return (
    <>
      <div className="stats">
        <div className="stat">
          <div className="stat__label">Latest scan</div>
          <div className="stat__value" style={{ fontSize: 20 }}>
            {latest?.date || '—'}
          </div>
          <div className="stat__note">{latest ? `${latest.discovered} roles discovered` : 'no scan on record'}</div>
        </div>
        <div className="stat">
          <div className="stat__label">Evaluated</div>
          <div className="stat__value">{meta.counts.evaluated}</div>
          <div className="stat__note">holistic score on file</div>
        </div>
        <div className="stat">
          <div className="stat__label">Pre-scored only</div>
          <div className="stat__value">{waiting.length}</div>
          <div className="stat__note">awaiting an evaluation</div>
        </div>
        <div className="stat">
          <div className="stat__label">Tracked history</div>
          <div className="stat__value">{data?.history.total ?? '—'}</div>
          <div className="stat__note">URLs in scan-history.tsv</div>
        </div>
      </div>

      {error ? <div className="notice notice--error">{error}</div> : null}

      <div className="panel-grid">
        <section className="panel">
          <div className="panel__head">
            <h2>Latest scan</h2>
            <button type="button" className="btn btn--sm" onClick={runScan} disabled={running}>
              <RefreshCw size={12} /> {running ? 'Starting…' : 'Run scan'}
            </button>
          </div>
          {latest ? (
            <>
              <div className="country-row">
                <span>Roles discovered</span>
                <span>{latest.discovered}</span>
              </div>
              <div className="country-row">
                <span>Results file</span>
                <span>{latest.file.split('/').pop()}</span>
              </div>
              <div className="section-title">Sources</div>
              {providers.map(([provider, count]) => (
                <div className="source-row" key={provider}>
                  <span>{provider}</span>
                  <span className="track">
                    <i style={{ width: `${(count / providerMax) * 100}%` }} />
                  </span>
                  <span>{count}</span>
                </div>
              ))}
            </>
          ) : (
            <p className="drawer__empty">No daily scan yet. Run one to populate the queue.</p>
          )}
        </section>

        <section className="panel">
          <div className="panel__head">
            <h2>Workflow</h2>
            <span>orchestrator phases</span>
          </div>
          <form className="wf-form" onSubmit={runWorkflow}>
            <label className="wf-form__row" htmlFor="wf-phase">
              <span>Phase</span>
              <select
                id="wf-phase"
                className="select"
                value={phase}
                onChange={(event) => setPhase(event.target.value)}
              >
                {PHASES.map((item) => (
                  <option key={item.value} value={item.value}>{item.label}</option>
                ))}
              </select>
            </label>
            <label className="wf-form__row" htmlFor="wf-run">
              <span>Run ID</span>
              <input
                id="wf-run"
                className="wf-form__input"
                value={runId}
                onChange={(event) => setRunId(event.target.value)}
                placeholder={needsRunId ? 'required' : 'auto-generated'}
                aria-required={needsRunId}
              />
            </label>
            <label className="wf-form__check" htmlFor="wf-dry">
              <input
                id="wf-dry"
                type="checkbox"
                checked={dryRun}
                onChange={(event) => setDryRun(event.target.checked)}
              />
              <span>
                Dry run
                <small>Set when a run starts; later phases keep the run's setting.</small>
              </span>
            </label>
            <button
              type="submit"
              className="btn btn--sm"
              disabled={startingWorkflow || (needsRunId && !runId.trim())}
            >
              <Play size={12} /> {startingWorkflow ? 'Queuing…' : 'Run phase'}
            </button>
          </form>
        </section>

        <section className="panel">
          <div className="panel__head">
            <h2>History</h2>
            <span>scan-history.tsv</span>
          </div>
          {data ? (
            <>
              {Object.entries(data.history.byStatus).map(([status, count]) => (
                <div className="country-row" key={status}>
                  <span>{status.replace(/_/g, ' ')}</span>
                  <span>{count}</span>
                </div>
              ))}
              <div className="section-title">Scans on disk</div>
              <div className="scan-list">
                {(data.scans.length ? data.scans : meta.scans).slice(0, 5).map((scan) => (
                  <div className="scan-row" key={scan.date}>
                    <b>{scan.date}</b>
                    <span>{scan.discovered} roles found</span>
                    <span>
                      {Object.keys(scan.providers).length}{' '}
                      {Object.keys(scan.providers).length === 1 ? 'source' : 'sources'}
                    </span>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <p className="drawer__empty">{error ? 'History unavailable.' : 'Loading…'}</p>
          )}
        </section>

        <section className="panel panel--wide">
          <div className="panel__head">
            <h2>Awaiting evaluation</h2>
            <span>{waiting.length} roles with a deterministic pre-score</span>
          </div>
          {waiting.length ? (
            <div className="simple-list">
              {waiting.map((posting) => (
                <div className="simple-row" key={posting.id}>
                  <span className="simple-row__score">{posting.prescore?.toFixed(1) ?? '—'}</span>
                  <span className="simple-row__main">
                    <b>{posting.role}</b>
                    <small>
                      {posting.company}
                      {posting.location ? ` · ${posting.location}` : ''} ·{' '}
                      {posting.ageDays === null ? 'age unknown' : `${shortAge(posting.ageDays)} old`}
                    </small>
                  </span>
                  <span className="simple-row__band">{posting.prescoreBand?.replace('_', ' ') || 'pre-score'}</span>
                  {posting.url ? (
                    <a
                      className="icon-btn"
                      href={posting.url}
                      target="_blank"
                      rel="noreferrer"
                      aria-label="Open the posting"
                    >
                      <ExternalLink size={15} />
                    </a>
                  ) : null}
                </div>
              ))}
            </div>
          ) : (
            <p className="drawer__empty">Every scanned role has a full evaluation.</p>
          )}
        </section>
      </div>
    </>
  );
}
