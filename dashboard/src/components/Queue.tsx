import { FolderOpen, ExternalLink, FileText } from 'lucide-react';
import type { CanonicalStatus, Posting } from '../types';
import StatusControl from './StatusControl';
import { ageText, clampText, scoreCaption, scoreText, shortAge } from '../lib/format';
import { rowCaps, useViewport } from '../lib/useViewport';

interface Props {
  postings: Posting[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onStatus: (posting: Posting, status: CanonicalStatus, reason?: string) => void;
  onReveal: (posting: Posting, target: 'report' | 'jd' | 'output') => void;
  picking: boolean;
  pickedIds: Set<string>;
  onTogglePick: (id: string) => void;
  allVisiblePicked: boolean;
  onToggleAll: () => void;
}

export default function Queue({
  postings,
  selectedId,
  onSelect,
  onStatus,
  onReveal,
  picking,
  pickedIds,
  onTogglePick,
  allVisiblePicked,
  onToggleAll,
}: Props) {
  const caps = rowCaps(useViewport());
  if (!postings.length) {
    return (
      <div className="qempty">
        No roles match these filters. Clear the search, or run a scan to add today&apos;s postings.
      </div>
    );
  }

  return (
    <div role="table" aria-label="Ranked postings">
      <div className="qhead" role="row">
        {picking ? (
          <span className="qpickcell" role="columnheader">
            <input
              type="checkbox"
              className="qcheck"
              checked={allVisiblePicked}
              onChange={onToggleAll}
              aria-label="Select all visible postings"
            />
          </span>
        ) : (
          <span className="num" role="columnheader">
            Score
          </span>
        )}
        <span role="columnheader">Role</span>
        <span role="columnheader">Archetype</span>
        <span role="columnheader">Status</span>
        <span className="num" role="columnheader">
          Age
        </span>
        <span role="columnheader" aria-label="Actions" />
      </div>

      {postings.map((posting) => {
        const folderTarget = posting.reportAvailable ? 'report' : 'jd';
        return (
          <div
            key={posting.id}
            role="row"
            className={`qrow ${posting.id === selectedId ? 'qrow--active' : ''} ${pickedIds.has(posting.id) ? 'qrow--picked' : ''}`}
            onClick={() => (picking ? onTogglePick(posting.id) : onSelect(posting.id))}
            tabIndex={0}
            onKeyDown={(event) => {
              if (event.target !== event.currentTarget) return;
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                if (picking) onTogglePick(posting.id);
                else onSelect(posting.id);
              }
            }}
            aria-selected={picking ? pickedIds.has(posting.id) : posting.id === selectedId}
          >
            {picking ? (
              <div className="qscore qscore--pick" role="cell">
                <input
                  type="checkbox"
                  className="qcheck"
                  checked={pickedIds.has(posting.id)}
                  onChange={() => onTogglePick(posting.id)}
                  onClick={(event) => event.stopPropagation()}
                  aria-label={`Select ${posting.company} ${posting.role}`}
                />
              </div>
            ) : (
              <div
                className={`qscore ${posting.score === null && posting.prescore === null ? 'qscore--none' : ''}`}
                data-band={posting.band}
                role="cell"
              >
                {scoreText(posting)}
                <small>{scoreCaption(posting)}</small>
              </div>
            )}

            <div className="qmain" role="cell">
              <div className="qrole" title={posting.role}>
                {clampText(posting.role, caps.role)}
              </div>
              <div
                className="qcompany"
                title={`${posting.company}${posting.location ? ` · ${posting.location}` : ''}`}
              >
                {clampText(
                  `${posting.company}${posting.location ? ` · ${posting.location}` : ''}`,
                  caps.company,
                )}
              </div>
            </div>

            <div className="qarch" role="cell">
              <span title={posting.archetype || 'Not evaluated'}>
                {clampText(posting.archetype || 'Not evaluated yet', caps.archetype)}
              </span>
              <span className="qdate">{posting.postedDate || posting.date || '—'}</span>
            </div>

            <div className="qstatus" role="cell">
              <StatusControl
                status={posting.status}
                onChange={(status, reason) => onStatus(posting, status, reason)}
              />
              {posting.liveness?.status === 'expired' ? (
                <span className="qlive qlive--expired" title={posting.liveness.reason}>
                  closed
                </span>
              ) : null}
            </div>

            <div
              className={`qage ${(posting.ageDays ?? 0) > 90 ? 'qage--stale' : ''}`}
              role="cell"
              title={posting.ageDays === null ? 'Posting age unknown' : `Seen ${ageText(posting.ageDays)} ago`}
            >
              {shortAge(posting.ageDays)}
            </div>

            <div className="qactions" role="cell">
              {posting.url ? (
                <a
                  className="icon-btn"
                  href={posting.url}
                  target="_blank"
                  rel="noreferrer"
                  title="Open the posting"
                  aria-label="Open the posting"
                  onClick={(event) => event.stopPropagation()}
                >
                  <ExternalLink size={15} strokeWidth={1.6} />
                </a>
              ) : null}
              {posting.reportAvailable || posting.jdAvailable ? (
                <button
                  type="button"
                  className="icon-btn"
                  title={posting.reportAvailable ? 'Reveal the report file' : 'Reveal the job description file'}
                  aria-label="Reveal in file manager"
                  onClick={(event) => {
                    event.stopPropagation();
                    onReveal(posting, folderTarget);
                  }}
                >
                  {posting.reportAvailable ? (
                    <FileText size={15} strokeWidth={1.6} />
                  ) : (
                    <FolderOpen size={15} strokeWidth={1.6} />
                  )}
                </button>
              ) : null}
              {posting.packageFiles.length ? (
                <button
                  type="button"
                  className="icon-btn"
                  title="Open the application folder (CV and cover letter)"
                  aria-label="Open the application folder"
                  onClick={(event) => {
                    event.stopPropagation();
                    onReveal(posting, 'output');
                  }}
                >
                  <FolderOpen size={15} strokeWidth={1.6} />
                </button>
              ) : null}
            </div>
          </div>
        );
      })}
    </div>
  );
}
