import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, RefreshCw, Search, X } from 'lucide-react';
import Rail, { type View } from './components/Rail';
import Queue from './components/Queue';
import DetailPanel, { type RevealTarget } from './components/DetailPanel';
import ScoreLadder from './components/ScoreLadder';
import BulkBar, { type BulkAction } from './components/BulkBar';
import JobMonitor from './components/JobMonitor';
import Toasts, { useToasts } from './components/Toasts';
import TrackerView from './views/TrackerView';
import ScansView from './views/ScansView';
import ProfileView from './views/ProfileView';
import {
  bulkSetStatus,
  checkPostingLiveness,
  describeError,
  fetchPostings,
  fetchProfile,
  generatePackages,
  generatePostingPackage,
  revealPath,
  setPostingNotes,
  setPostingStatus,
  startLiveness,
} from './lib/api';
import type { CanonicalStatus, Job, Meta, Posting, Profile } from './types';
import { statusLabel } from './components/StatusControl';

type Tab = 'all' | 'apply' | 'consider' | 'pass' | 'untriaged';
type Sort = 'score' | 'fresh' | 'company';

const EMPTY_META: Meta = {
  generatedAt: '',
  today: '',
  counts: {
    evaluated: 0,
    scanned: 0,
    apply: 0,
    consider: 0,
    pass: 0,
    untriaged: 0,
    tracked: 0,
    sent: 0,
    responded: 0,
    interviews: 0,
    offers: 0,
    responseRate: null,
  },
  latestScan: null,
  scans: [],
  outputFolder: 'output',
  reportsFolder: 'reports',
};

function readView(): View {
  const hash = window.location.hash.replace(/^#\/?/, '');
  return hash === 'tracker' || hash === 'scans' || hash === 'profile' ? hash : 'queue';
}

function ago(iso: string): string {
  if (!iso) return '';
  const minutes = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60_000));
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  return `${Math.round(minutes / 60)} h ago`;
}

export default function App() {
  const [view, setView] = useState<View>(readView);
  const [postings, setPostings] = useState<Posting[]>([]);
  const [meta, setMeta] = useState<Meta>(EMPTY_META);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [profileError, setProfileError] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('all');
  const [sort, setSort] = useState<Sort>('score');
  const [query, setQuery] = useState('');
  const [keysOpen, setKeysOpen] = useState(false);
  const [picking, setPicking] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(() => new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const [jobId, setJobId] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const { items: toasts, push, dismiss } = useToasts();

  useEffect(() => {
    const onHash = () => setView(readView());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  // A view change is a new screen: no stale selection, no inherited scroll.
  useEffect(() => {
    setSelectedId(null);
    setPicking(false);
    setPicked(new Set());
    window.scrollTo(0, 0);
  }, [view]);

  const load = useCallback(
    async (mode: 'initial' | 'refresh' = 'initial') => {
      if (mode === 'initial') setLoading(true);
      else setRefreshing(true);
      setError('');
      try {
        const payload = await fetchPostings();
        setPostings(payload.postings);
        setMeta(payload.meta);
      } catch (err) {
        setError(describeError(err));
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [],
  );

  useEffect(() => {
    void load('initial');
    fetchProfile()
      .then(setProfile)
      .catch((err: Error) => setProfileError(err.message));
  }, [load]);

  const navigate = (next: View) => {
    setView(next);
    window.location.hash = `#/${next}`;
  };

  const queueUniverse = useMemo(
    () => postings.filter((posting) => posting.origin !== 'tracker'),
    [postings],
  );

  const counts = useMemo(
    () => ({
      all: queueUniverse.length,
      apply: queueUniverse.filter((posting) => posting.band === 'apply').length,
      consider: queueUniverse.filter((posting) => posting.band === 'consider').length,
      pass: queueUniverse.filter((posting) => posting.band === 'pass').length,
      untriaged: queueUniverse.filter(
        (posting) => !posting.status || posting.status === 'Evaluated',
      ).length,
    }),
    [queueUniverse],
  );

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const filtered = queueUniverse.filter((posting) => {
      if (tab === 'apply' && posting.band !== 'apply') return false;
      if (tab === 'consider' && posting.band !== 'consider') return false;
      if (tab === 'pass' && posting.band !== 'pass') return false;
      if (tab === 'untriaged' && posting.status && posting.status !== 'Evaluated') return false;
      if (!needle) return true;
      const haystack = [
        posting.company,
        posting.role,
        posting.archetype,
        posting.location,
        posting.notes,
        ...posting.keywords,
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(needle);
    });

    return filtered.sort((a, b) => {
      if (sort === 'fresh') {
        const left = a.ageDays ?? Number.POSITIVE_INFINITY;
        const right = b.ageDays ?? Number.POSITIVE_INFINITY;
        return left - right || b.sortScore - a.sortScore;
      }
      if (sort === 'company') return a.company.localeCompare(b.company);
      // A holistic score always outranks a deterministic pre-score: an
      // unevaluated role should never sit above one the analyst has read.
      const aEvaluated = a.score !== null ? 1 : 0;
      const bEvaluated = b.score !== null ? 1 : 0;
      return bEvaluated - aEvaluated || b.sortScore - a.sortScore || a.company.localeCompare(b.company);
    });
  }, [queueUniverse, tab, query, sort]);

  const selected = postings.find((posting) => posting.id === selectedId) || null;

  const focus = useMemo(() => {
    const open = queueUniverse
      .filter((posting) => !posting.status || posting.status === 'Evaluated')
      .sort((a, b) => b.sortScore - a.sortScore);
    const evaluated = open.filter((posting) => posting.score !== null);
    return evaluated[0] || open[0] || queueUniverse[0] || null;
  }, [queueUniverse]);

  const flash = useCallback(
    (message: string, tone: 'info' | 'ok' | 'error' = 'ok') => push(message, tone),
    [push],
  );

  const changeStatus = useCallback(
    async (posting: Posting, status: CanonicalStatus, reason?: string) => {
      try {
        await setPostingStatus(posting.id, status, reason);
        await load('refresh');
        flash(`${posting.company} → ${statusLabel(status)}`, 'ok');
      } catch (err) {
        flash(describeError(err), 'error');
      }
    },
    [flash, load],
  );

  const saveNotes = useCallback(
    async (posting: Posting, notes: string) => {
      try {
        await setPostingNotes(posting.id, notes);
        await load('refresh');
        return true;
      } catch (err) {
        flash(describeError(err), 'error');
        return false;
      }
    },
    [flash, load],
  );

  const reveal = useCallback(
    async (posting: Posting, target: RevealTarget, filename?: string) => {
      try {
        const result = await revealPath(posting.id, target, filename);
        if (result.ok) {
          flash(result.message, 'ok');
        } else {
          try {
            await navigator.clipboard.writeText(result.path);
          } catch {
            // The path still appears in the message below.
          }
          flash(`${result.message}: ${result.path}`, 'error');
        }
      } catch (err) {
        flash(describeError(err), 'error');
      }
    },
    [flash],
  );

  // ── Selection + bulk actions ──────────────────────────────────────────
  const allVisiblePicked = visible.length > 0 && visible.every((posting) => picked.has(posting.id));

  const togglePick = useCallback((id: string) => {
    setPicked((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const toggleAllVisible = useCallback(() => {
    setPicked((current) => {
      const next = new Set(current);
      const all = visible.length > 0 && visible.every((posting) => next.has(posting.id));
      for (const posting of visible) {
        if (all) next.delete(posting.id);
        else next.add(posting.id);
      }
      return next;
    });
  }, [visible]);

  const exitPicking = useCallback(() => {
    setPicking(false);
    setPicked(new Set());
    setBulkBusy(false);
  }, []);

  const runBulkStatus = useCallback(
    async (action: BulkAction) => {
      const ids = [...picked];
      if (!ids.length) return;
      setBulkBusy(true);
      try {
        const result = await bulkSetStatus(ids, action.status, action.reason);
        await load('refresh');
        const failed = result.results.find((row) => !row.ok);
        flash(
          `${result.updated} marked ${statusLabel(action.status)}${result.failed ? ` · ${result.failed} failed` : ''}`,
          result.failed ? 'info' : 'ok',
        );
        if (failed?.error) flash(failed.error, 'error');
        exitPicking();
      } catch (err) {
        flash(describeError(err), 'error');
      } finally {
        setBulkBusy(false);
      }
    },
    [picked, load, flash, exitPicking],
  );

  const runBulkLiveness = useCallback(async () => {
    const ids = [...picked];
    if (!ids.length) return;
    setBulkBusy(true);
    try {
      const result = await startLiveness(ids);
      setJobId(result.job.id);
      flash(result.message, 'info');
      exitPicking();
    } catch (err) {
      flash(describeError(err), 'error');
    } finally {
      setBulkBusy(false);
    }
  }, [picked, flash, exitPicking]);

  const runBulkPackages = useCallback(async () => {
    const ids = [...picked];
    if (!ids.length) return;
    setBulkBusy(true);
    try {
      const result = await generatePackages(ids);
      setJobId(result.job.id);
      flash(result.message, 'info');
      exitPicking();
    } catch (err) {
      flash(describeError(err), 'error');
    } finally {
      setBulkBusy(false);
    }
  }, [picked, flash, exitPicking]);

  const checkLivenessFor = useCallback(
    async (posting: Posting) => {
      try {
        const result = await checkPostingLiveness(posting.id);
        setJobId(result.job.id);
        flash(result.message, 'info');
      } catch (err) {
        flash(describeError(err), 'error');
      }
    },
    [flash],
  );

  const generatePackageFor = useCallback(
    async (posting: Posting) => {
      try {
        const result = await generatePostingPackage(posting.id);
        setJobId(result.job.id);
        flash(result.message, 'info');
      } catch (err) {
        flash(describeError(err), 'error');
      }
    },
    [flash],
  );

  const onJobFinished = useCallback(
    async (job: Job) => {
      await load('refresh');
      if (job.status === 'failed') {
        flash(`${job.error?.code || 'Job failed'}: ${job.error?.message || 'See the job monitor'}`, 'error');
        return;
      }
      if (job.status === 'cancelled') {
        flash(`${job.title} cancelled`, 'info');
        return;
      }
      const result = job.result || {};
      if (job.type === 'liveness') {
        flash(
          `Liveness: ${result.active ?? 0} active · ${result.expired ?? 0} expired · ${result.uncertain ?? 0} uncertain`,
          Number(result.expired || 0) > 0 ? 'info' : 'ok',
        );
      } else if (job.type === 'package') {
        const items = Array.isArray(result.results)
          ? (result.results as Array<Record<string, unknown>>)
          : [];
        const cvOnly = items.filter((item) => item.coverLetterMissing).length;
        flash(
          `Packages: ${result.generated ?? 0} generated${cvOnly ? ` · ${cvOnly} CV-only (no humanized draft)` : ''}${result.failed ? ` · ${result.failed} failed` : ''}`,
          result.failed || cvOnly ? 'info' : 'ok',
        );
      } else if (job.type === 'workflow') {
        flash(`Workflow ${String(result.phase || 'phase')} completed`, 'ok');
      } else if (job.type === 'scan') {
        flash(`Scan: ${result.newRoles ?? 0} new role${result.newRoles === 1 ? '' : 's'}`, 'ok');
      }
    },
    [load, flash],
  );

  // Keyboard triage: navigate the visible queue and act on the selection.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing =
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);
      if (event.key === 'Escape') {
        if (keysOpen) setKeysOpen(false);
        else if (picking) exitPicking();
        else if (selectedId) setSelectedId(null);
        else if (typing) target?.blur();
        return;
      }
      if (typing) return;

      if (event.key === '/') {
        event.preventDefault();
        searchRef.current?.focus();
        return;
      }
      if (event.key === '?') {
        event.preventDefault();
        setKeysOpen(true);
        return;
      }
      if (view !== 'queue' || !visible.length) return;

      const index = visible.findIndex((posting) => posting.id === selectedId);
      if (event.key === 'j' || event.key === 'k') {
        event.preventDefault();
        const delta = event.key === 'j' ? 1 : -1;
        const next = index === -1 ? 0 : (index + delta + visible.length) % visible.length;
        setSelectedId(visible[next].id);
        return;
      }

      const current = visible[index] || focus;
      if (!current || picking) return;
      if (event.key === 'a') {
        event.preventDefault();
        void changeStatus(current, 'Applied');
      } else if (event.key === 'x') {
        event.preventDefault();
        void changeStatus(current, 'SKIP', 'Not relevant');
      } else if (event.key === 'u') {
        event.preventDefault();
        void changeStatus(current, 'Discarded', 'No longer available');
      } else if (event.key === 'r') {
        event.preventDefault();
        void reveal(current, current.reportAvailable ? 'report' : 'jd');
      } else if (event.key === 'o' && current.url) {
        event.preventDefault();
        window.open(current.url, '_blank', 'noopener');
      } else if (event.key === 'Enter' && !selectedId) {
        event.preventDefault();
        setSelectedId(current.id);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [changeStatus, exitPicking, focus, keysOpen, picking, reveal, selectedId, view, visible]);

  useEffect(() => {
    const names: Record<View, string> = {
      queue: 'Queue',
      tracker: 'Applications',
      scans: 'Scans',
      profile: 'Profile',
    };
    document.title = `${names[view]} — Career-Ops`;
  }, [view]);

  const title =
    view === 'queue'
      ? 'Queue'
      : view === 'tracker'
        ? 'Applications'
        : view === 'scans'
          ? 'Scans'
          : 'Profile';

  const finding =
    view === 'queue'
      ? focus
        ? `${focus.company} leads at ${focus.score !== null ? `${focus.score.toFixed(1)}/5` : `${focus.prescore?.toFixed(1) ?? '—'} pre-score`}. ${counts.apply} roles clear the 4.0 apply line and ${counts.untriaged} are still untriaged.`
        : 'No roles in the queue yet. Run a scan or evaluate a posting to populate it.'
      : view === 'tracker'
        ? `${meta.counts.sent} applications sent, ${meta.counts.responded} replied, ${meta.counts.interviews} in interview. Quiet rows past 30 days are flagged.`
        : view === 'scans'
          ? `${meta.latestScan ? `${meta.latestScan.discovered} roles found on ${meta.latestScan.date}` : 'No scan on record'} and ${meta.counts.evaluated} evaluations available to triage.`
          : 'The profile the scoring reads, and the folders the dashboard reads from.';

  return (
    <div className="app">
      <Rail view={view} onNavigate={navigate} untriaged={meta.counts.untriaged} onShowKeys={() => setKeysOpen(true)} />

      <main className="main">
        <header className="page-head">
          <div>
            <h1>{title}</h1>
            <p className="page-sub">{finding}</p>
          </div>
          <div className="page-actions">
            {view === 'queue' ? (
              <button
                type="button"
                className="btn"
                onClick={() => focus && setSelectedId(focus.id)}
                disabled={!focus || picking}
              >
                Open next role
              </button>
            ) : null}
            <span className="stamp">
              {refreshing ? 'Refreshing…' : meta.generatedAt ? `Updated ${ago(meta.generatedAt)}` : 'Not loaded'}
            </span>
            <button
              type="button"
              className="icon-btn"
              aria-label="Refresh data"
              title="Refresh data"
              onClick={() => void load('refresh')}
              disabled={refreshing}
            >
              <RefreshCw size={16} className={refreshing ? 'spin' : undefined} />
            </button>
          </div>
        </header>

        {error ? (
          <div className="notice notice--error">
            <span>{error}</span>
            <button type="button" className="btn btn--sm" style={{ marginLeft: 'auto' }} onClick={() => void load('initial')}>
              Retry
            </button>
          </div>
        ) : null}

        {view === 'queue' ? (
          <>
            <div className="stats">
              <div className="stat">
                <div className="stat__label">Untriaged</div>
                <div className="stat__value">
                  {meta.counts.untriaged}
                  <small>of {meta.counts.scanned}</small>
                </div>
                <div className="stat__note">no decision recorded</div>
              </div>
              <div className="stat">
                <div className="stat__label">At 4.0 or above</div>
                <div className="stat__value">{meta.counts.apply}</div>
                <div className="stat__note">apply-first batch</div>
              </div>
              <div className="stat">
                <div className="stat__label">Applications sent</div>
                <div className="stat__value">{meta.counts.sent}</div>
                <div className="stat__note">all campaigns</div>
              </div>
              <div className="stat">
                <div className="stat__label">Interviewing</div>
                <div className="stat__value">{meta.counts.interviews}</div>
                <div className="stat__note">{meta.counts.offers} offers on record</div>
              </div>
            </div>

            <ScoreLadder postings={queueUniverse} selectedId={selectedId} onSelect={setSelectedId} />

            <div className="filters">
              <div className="tabs" role="tablist" aria-label="Score bands">
                {(
                  [
                    ['all', 'All'],
                    ['apply', 'Apply'],
                    ['consider', 'Consider'],
                    ['pass', 'Pass'],
                    ['untriaged', 'Untriaged'],
                  ] as Array<[Tab, string]>
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    role="tab"
                    className="tab"
                    aria-selected={tab === value}
                    onClick={() => setTab(value)}
                  >
                    {label}
                    <span className="tab__count">{counts[value]}</span>
                  </button>
                ))}
              </div>
              <div className="filters__tools">
                <button
                  type="button"
                  className={`btn btn--sm ${picking ? 'btn--primary' : ''}`}
                  aria-pressed={picking}
                  onClick={() => {
                    if (picking) exitPicking();
                    else {
                      setPicking(true);
                      setSelectedId(null);
                    }
                  }}
                >
                  <Check size={12} /> {picking ? 'Done' : 'Select'}
                </button>
                <div className="search">
                  <Search size={14} />
                  <input
                    ref={searchRef}
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder="Search roles"
                    aria-label="Search postings"
                  />
                </div>
                <select
                  className="select"
                  value={sort}
                  onChange={(event) => setSort(event.target.value as Sort)}
                  aria-label="Sort postings"
                >
                  <option value="score">Score, high to low</option>
                  <option value="fresh">Newest posting</option>
                  <option value="company">Company A–Z</option>
                </select>
              </div>
            </div>

            {picking ? (
              <BulkBar
                count={picked.size}
                busy={bulkBusy || picked.size === 0}
                onClear={() => setPicked(new Set())}
                onExit={exitPicking}
                onStatus={(action) => void runBulkStatus(action)}
                onLiveness={() => void runBulkLiveness()}
                onPackages={() => void runBulkPackages()}
              />
            ) : null}

            {loading ? (
              <div aria-label="Loading postings">
                {[0, 1, 2, 3, 4].map((row) => (
                  <div className="skel-row" key={row}>
                    <div className="skel" />
                    <div className="skel" />
                    <div className="skel" />
                  </div>
                ))}
              </div>
            ) : (
              <div className={`workspace ${selected ? '' : 'workspace--single'}`}>
                <div className="queue">
                  <Queue
                    postings={visible}
                    selectedId={selectedId}
                    onSelect={(id) => setSelectedId(id === selectedId ? null : id)}
                    onStatus={changeStatus}
                    onReveal={reveal}
                    picking={picking}
                    pickedIds={picked}
                    onTogglePick={togglePick}
                    allVisiblePicked={allVisiblePicked}
                    onToggleAll={toggleAllVisible}
                  />
                </div>
                {selected ? (
                  <DetailPanel
                    posting={selected}
                    outputFolder={meta.outputFolder}
                    onClose={() => setSelectedId(null)}
                    onStatus={changeStatus}
                    onNotes={saveNotes}
                    onReveal={reveal}
                    onCheckLiveness={(posting) => void checkLivenessFor(posting)}
                    onGeneratePackage={(posting) => void generatePackageFor(posting)}
                    onToast={flash}
                  />
                ) : null}
              </div>
            )}
          </>
        ) : null}

        {view === 'tracker' ? (
          loading ? (
            <p className="drawer__empty">Loading the tracker…</p>
          ) : (
            <div className={`workspace ${selected ? '' : 'workspace--single'}`}>
              <div>
                <TrackerView
                  postings={postings}
                  meta={meta}
                  selectedId={selectedId}
                  onSelect={(id) => setSelectedId(id === selectedId ? null : id)}
                  onStatus={changeStatus}
                />
              </div>
              {selected ? (
                <DetailPanel
                  posting={selected}
                  outputFolder={meta.outputFolder}
                  onClose={() => setSelectedId(null)}
                  onStatus={changeStatus}
                  onNotes={saveNotes}
                  onReveal={reveal}
                  onCheckLiveness={(posting) => void checkLivenessFor(posting)}
                  onGeneratePackage={(posting) => void generatePackageFor(posting)}
                  onToast={flash}
                />
              ) : null}
            </div>
          )
        ) : null}

        {view === 'scans' ? (
          <ScansView
            meta={meta}
            postings={postings}
            onToast={flash}
            onJob={(id) => setJobId(id)}
          />
        ) : null}

        {view === 'profile' ? (
          <ProfileView profile={profile} meta={meta} error={profileError} onToast={flash} />
        ) : null}
      </main>

      {jobId ? (
        <JobMonitor
          jobId={jobId}
          onFinished={(job) => void onJobFinished(job)}
          onDismiss={() => setJobId(null)}
          onToast={flash}
        />
      ) : null}

      <Toasts items={toasts} onDismiss={dismiss} />

      {keysOpen ? (
        <>
          <div className="backdrop" onClick={() => setKeysOpen(false)} />
          <div className="dialog" role="dialog" aria-modal="true" aria-label="Keyboard shortcuts">
            <div className="dialog__head">
              <h2>Keyboard shortcuts</h2>
              <button type="button" className="icon-btn" aria-label="Close" onClick={() => setKeysOpen(false)}>
                <X size={16} />
              </button>
            </div>
            {[
              ['j / k', 'Next / previous role'],
              ['Enter', 'Open the selected role'],
              ['a', 'Mark applied'],
              ['x', 'Not relevant'],
              ['u', 'No longer available'],
              ['o', 'Open the posting'],
              ['r', 'Reveal the report in the file manager'],
              ['/', 'Focus search'],
              ['Esc', 'Close the detail panel'],
            ].map(([key, description]) => (
              <div className="keyrow" key={key}>
                <span>{description}</span>
                <kbd>{key}</kbd>
              </div>
            ))}
          </div>
        </>
      ) : null}
    </div>
  );
}
