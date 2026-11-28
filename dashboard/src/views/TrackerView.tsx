import { useMemo, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import type { CanonicalStatus, Meta, Posting } from '../types';
import StatusControl from '../components/StatusControl';
import { clampText, isoDate, quietDays, scoreText } from '../lib/format';
import { rowCaps, useViewport } from '../lib/useViewport';

interface Props {
  postings: Posting[];
  meta: Meta;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onStatus: (posting: Posting, status: CanonicalStatus, reason?: string) => void;
}

type Tab = 'all' | 'sent' | 'responding' | 'closed';

const SENT = new Set(['Applied', 'Responded', 'Interview', 'Offer', 'Rejected']);
const RESPONDING = new Set(['Responded', 'Interview', 'Offer']);
const CLOSED = new Set(['Rejected', 'Discarded', 'SKIP']);

export default function TrackerView({ postings, meta, selectedId, onSelect, onStatus }: Props) {
  const [tab, setTab] = useState<Tab>('sent');
  const caps = rowCaps(useViewport());

  const tracked = useMemo(() => postings.filter((posting) => posting.trackerId !== null), [postings]);

  const filtered = useMemo(() => {
    const byTab = tracked.filter((posting) => {
      const status = posting.status || '';
      if (tab === 'sent') return SENT.has(status);
      if (tab === 'responding') return RESPONDING.has(status);
      if (tab === 'closed') return CLOSED.has(status);
      return true;
    });
    return byTab.sort(
      (a, b) =>
        (b.appliedDate || b.date || '').localeCompare(a.appliedDate || a.date || '') ||
        b.sortScore - a.sortScore,
    );
  }, [tracked, tab]);

  const counts = {
    all: tracked.length,
    sent: tracked.filter((posting) => SENT.has(posting.status || '')).length,
    responding: tracked.filter((posting) => RESPONDING.has(posting.status || '')).length,
    closed: tracked.filter((posting) => CLOSED.has(posting.status || '')).length,
  };

  return (
    <>
      <div className="stats">
        <div className="stat">
          <div className="stat__label">Applications sent</div>
          <div className="stat__value">{meta.counts.sent}</div>
          <div className="stat__note">across every batch</div>
        </div>
        <div className="stat">
          <div className="stat__label">Replied</div>
          <div className="stat__value">{meta.counts.responded}</div>
          <div className="stat__note">screening, interview or outcome</div>
        </div>
        <div className="stat">
          <div className="stat__label">Interviewing</div>
          <div className="stat__value">{meta.counts.interviews}</div>
          <div className="stat__note">{meta.counts.offers} offer{meta.counts.offers === 1 ? '' : 's'} on record</div>
        </div>
        <div className="stat">
          <div className="stat__label">Response rate</div>
          <div className="stat__value">
            {meta.counts.responseRate === null ? '—' : `${meta.counts.responseRate}%`}
          </div>
          <div className="stat__note">replies ÷ applications sent</div>
        </div>
      </div>

      <div className="filters">
        <div className="tabs" role="tablist" aria-label="Application states">
          {(
            [
              ['all', 'All tracked'],
              ['sent', 'Sent'],
              ['responding', 'Responding'],
              ['closed', 'Closed'],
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
          <span className="stamp">{filtered.length} rows</span>
        </div>
      </div>

      {filtered.length ? (
        <div className="tracker-table" role="table" aria-label="Applications">
          <div className="qhead" role="row">
            <span role="columnheader">Role</span>
            <span className="num" role="columnheader">Score</span>
            <span role="columnheader">Status</span>
            <span role="columnheader">Applied</span>
            <span className="num" role="columnheader">Quiet</span>
            <span role="columnheader" aria-label="Actions" />
          </div>
          {filtered.map((posting) => {
            const quiet = quietDays(posting);
            const isClosed = CLOSED.has(posting.status || '');
            return (
              <div
                key={posting.id}
                role="row"
                className={`qrow ${posting.id === selectedId ? 'qrow--active' : ''}`}
                tabIndex={0}
                aria-selected={posting.id === selectedId}
                onClick={() => onSelect(posting.id)}
                onKeyDown={(event) => {
                  if (event.target !== event.currentTarget) return;
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    onSelect(posting.id);
                  }
                }}
              >
                <div className="qmain" role="cell">
                  <div className="qrole" title={posting.role}>
                    {clampText(posting.role, caps.role)}
                  </div>
                  <div className="qcompany" title={posting.company}>
                    {clampText(
                      `${posting.company}${posting.location ? ` · ${posting.location}` : ''}`,
                      caps.company,
                    )}
                  </div>
                </div>
                <div className="qscore" data-band={posting.band} role="cell">
                  {scoreText(posting)}
                </div>
                <div className="qstatus" role="cell">
                  <StatusControl
                    status={posting.status}
                    onChange={(status, reason) => onStatus(posting, status, reason)}
                  />
                </div>
                <div className="qdate" role="cell" style={{ color: '#8a8c92' }}>
                  {isoDate(posting.appliedDate)}
                </div>
                <div
                  className={`qage ${!isClosed && quiet !== null && quiet > 30 ? 'qage--stale' : ''}`}
                  role="cell"
                  title={!isClosed && quiet !== null && quiet > 14 ? 'No reply yet — a follow-up is worth considering' : ''}
                >
                  {isClosed || quiet === null ? '—' : `${quiet}d`}
                </div>
                <div className="qactions" role="cell">
                  {posting.url ? (
                    <a
                      className="icon-btn"
                      href={posting.url}
                      target="_blank"
                      rel="noreferrer"
                      aria-label="Open the posting"
                      title="Open the posting"
                      onClick={(event) => event.stopPropagation()}
                    >
                      <ExternalLink size={15} strokeWidth={1.6} />
                    </a>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="qempty">Nothing in this state yet.</div>
      )}
    </>
  );
}
