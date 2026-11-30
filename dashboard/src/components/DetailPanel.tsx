import { useEffect, useState } from 'react';
import {
  Activity,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  FolderOpen,
  FileText,
  X,
} from 'lucide-react';
import type { CanonicalStatus, Posting } from '../types';
import StatusControl from './StatusControl';
import Markdown from './Markdown';
import { fetchDocument } from '../lib/api';
import { artifactUrl } from '../lib/api';
import { ageText, isoDate, quietDays, scoreCaption, scoreText } from '../lib/format';

export type RevealTarget = 'report' | 'jd' | 'output' | 'file';

interface Props {
  posting: Posting;
  outputFolder: string;
  onClose: () => void;
  onStatus: (posting: Posting, status: CanonicalStatus, reason?: string) => void;
  onNotes: (posting: Posting, notes: string) => Promise<boolean>;
  onReveal: (posting: Posting, target: RevealTarget, filename?: string) => void;
  onCheckLiveness: (posting: Posting) => void;
  onGeneratePackage: (posting: Posting) => void;
  onToast: (message: string, tone?: 'info' | 'ok' | 'error') => void;
}

function dash(value: string | null | undefined) {
  return value && String(value).trim() ? value : '—';
}

function parseDim(value: string): number | null {
  const n = Number(String(value).replace(/[^\d.]/g, ''));
  return Number.isFinite(n) && n > 0 ? Math.min(5, n) : null;
}

export default function DetailPanel({
  posting,
  outputFolder,
  onClose,
  onStatus,
  onNotes,
  onReveal,
  onCheckLiveness,
  onGeneratePackage,
  onToast,
}: Props) {
  const [docOpen, setDocOpen] = useState(false);
  const [doc, setDoc] = useState<string | null>(null);
  const [docError, setDocError] = useState('');
  const [docLoading, setDocLoading] = useState(false);
  const [notes, setNotes] = useState(posting.notes);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setDocOpen(false);
    setDoc(null);
    setDocError('');
    setNotes(posting.notes);
  }, [posting.id, posting.notes]);

  const docType = posting.reportAvailable ? 'report' : 'jd';
  const docLabel = posting.reportAvailable ? 'Full evaluation' : 'Job description';
  const canShowDoc = posting.reportAvailable || posting.jdAvailable;

  const toggleDoc = async () => {
    if (docOpen) {
      setDocOpen(false);
      return;
    }
    setDocOpen(true);
    if (doc !== null || !canShowDoc) return;
    setDocLoading(true);
    setDocError('');
    try {
      const result = await fetchDocument(posting.id, docType);
      setDoc(result.markdown);
    } catch (error) {
      setDocError(error instanceof Error ? error.message : 'Could not load the document');
    } finally {
      setDocLoading(false);
    }
  };

  const saveNotes = async () => {
    setSaving(true);
    const ok = await onNotes(posting, notes);
    setSaving(false);
    if (ok) onToast('Notes saved', 'ok');
  };

  // A triage click must not discard text still sitting in the notes box:
  // save it first (the textarea blurs on click), then move the status.
  const triage = async (status: CanonicalStatus, reason?: string) => {
    if (notes !== posting.notes) {
      const saved = await onNotes(posting, notes);
      if (!saved) return;
    }
    onStatus(posting, status, reason);
  };

  const quiet = quietDays(posting);
  const sent = ['Applied', 'Responded', 'Interview', 'Offer', 'Rejected'].includes(posting.status || '');

  const copy = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      onToast('Path copied', 'ok');
    } catch {
      onToast('Could not copy the path', 'error');
    }
  };

  return (
    <aside className="drawer" aria-label={`Details for ${posting.company} ${posting.role}`}>
      <div className="drawer__head">
        <div>
          <div className="drawer__score">
            {scoreText(posting)}
            {posting.score !== null ? <span>/ 5</span> : null}
          </div>
          <div className="drawer__band">
            {scoreCaption(posting)}
            {posting.score === null && posting.scoreNote ? ` — ${posting.scoreNote}` : ''}
          </div>
        </div>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Close details">
          <X size={16} />
        </button>
      </div>

      <h2>{posting.role}</h2>
      <div className="drawer__company">
        {posting.company}
        {posting.location ? ` · ${posting.location}` : ''}
      </div>

      <div className="drawer__actions">
        {posting.status !== 'Applied' ? (
          <button
            type="button"
            className="btn btn--primary"
            onClick={() => void triage('Applied')}
          >
            <Check size={14} /> Mark applied
          </button>
        ) : (
          <span className="pill pill--applied" style={{ alignSelf: 'center' }}>
            <span className="pill__dot" /> Applied {posting.appliedDate ? `· ${isoDate(posting.appliedDate)}` : ''}
          </span>
        )}
        <button
          type="button"
          className="btn"
          onClick={() => void triage('SKIP', 'Not relevant')}
        >
          Not relevant
        </button>
        <button
          type="button"
          className="btn"
          onClick={() => void triage('Discarded', 'No longer available')}
        >
          No longer available
        </button>
        <StatusControl
          status={posting.status}
          onChange={(status, reason) => void triage(status, reason)}
          align="right"
        />
        {posting.url ? (
          <a className="btn" href={posting.url} target="_blank" rel="noreferrer">
            <ExternalLink size={14} /> Posting
          </a>
        ) : null}
        {posting.url ? (
          <button type="button" className="btn" onClick={() => onCheckLiveness(posting)}>
            <Activity size={14} /> Check liveness
          </button>
        ) : null}
        <button type="button" className="btn" onClick={() => onGeneratePackage(posting)}>
          <FileText size={14} /> Generate package
        </button>
      </div>

      {posting.liveness?.status === 'expired' &&
      !['Applied', 'Responded', 'Interview', 'Offer', 'Rejected', 'Discarded'].includes(
        posting.status || '',
      ) ? (
        <div className="notice notice--error" style={{ marginTop: 12, marginBottom: 0 }}>
          <span>
            This posting looks closed — {posting.liveness.reason}. Checked{' '}
            {posting.livenessAgeDays === 0 ? 'today' : `${posting.livenessAgeDays} days ago`}.
          </span>
          <button
            type="button"
            className="btn btn--sm"
            style={{ marginLeft: 'auto', flex: 'none' }}
            onClick={() => void triage('Discarded', 'No longer available')}
          >
            Mark closed
          </button>
        </div>
      ) : null}

      <dl className="meta-grid">
        <div>
          <dt>Posted</dt>
          <dd>{posting.postedDate ? `${posting.postedDate} · ${ageText(posting.ageDays)} old` : '—'}</dd>
        </div>
        <div>
          <dt>Seniority</dt>
          <dd>{dash(posting.seniority)}</dd>
        </div>
        <div>
          <dt>Archetype</dt>
          <dd>{dash(posting.archetype)}</dd>
        </div>
        <div>
          <dt>Posting check</dt>
          <dd>{dash(posting.legitimacy)}</dd>
        </div>
        <div>
          <dt>Score confidence</dt>
          <dd>{dash(posting.confidence)}</dd>
        </div>
        <div>
          <dt>Work authorisation</dt>
          <dd>{dash(posting.workAuth)}</dd>
        </div>
        <div>
          <dt>Posting liveness</dt>
          <dd>
            {posting.liveness ? (
              <span className={`live live--${posting.liveness.status}`} title={posting.liveness.reason}>
                {posting.liveness.status}
                {posting.livenessAgeDays !== null
                  ? ` · ${posting.livenessAgeDays === 0 ? 'today' : `${posting.livenessAgeDays}d ago`}`
                  : ''}
              </span>
            ) : (
              'not checked'
            )}
          </dd>
        </div>
        {sent && quiet !== null ? (
          <div>
            <dt>Quiet for</dt>
            <dd>{quiet} days</dd>
          </div>
        ) : null}
        {posting.teamSize ? (
          <div>
            <dt>Team</dt>
            <dd>{posting.teamSize}</dd>
          </div>
        ) : null}
      </dl>

      {posting.tldr ? (
        <>
          <div className="section-title">The role in one line</div>
          <p className="tldr">{posting.tldr}</p>
        </>
      ) : null}

      {posting.prescoreRows.length ? (
        <>
          <div className="section-title">
            <span>Pre-score breakdown</span>
            <span>{posting.prescore !== null ? `${posting.prescore.toFixed(1)} triage` : ''}</span>
          </div>
          <div className="dims">
            {posting.prescoreRows.map((row) => {
              const value = parseDim(row.score);
              return (
                <div className="dim" key={row.dimension}>
                  <div className="dim__top">
                    <span>{row.dimension}</span>
                    <span>{row.score || '—'}</span>
                  </div>
                  <div className="dim__track">
                    <div
                      className={`dim__fill ${value === null ? 'dim__fill--unknown' : ''}`}
                      style={{ width: value === null ? '0%' : `${(value / 5) * 100}%` }}
                    />
                  </div>
                  {row.evidence ? <div className="dim__evidence">{row.evidence}</div> : null}
                </div>
              );
            })}
          </div>
        </>
      ) : null}

      {posting.gaps.length ? (
        <>
          <div className="section-title">Gaps worth naming</div>
          <ol className="gaps">
            {posting.gaps.map((gap, index) => (
              <li key={index}>
                <i>{index + 1}.</i>
                <span>{gap}</span>
              </li>
            ))}
          </ol>
        </>
      ) : null}

      {posting.keywords.length ? (
        <>
          <div className="section-title">Keywords to mirror</div>
          <div className="kw">
            {posting.keywords.slice(0, 14).map((keyword) => (
              <span key={keyword}>{keyword}</span>
            ))}
          </div>
        </>
      ) : null}

      <div className="section-title">
        <span>Application files</span>
        <span>{posting.packageFiles.length ? `${posting.packageFiles.length} in ${outputFolder}` : outputFolder}</span>
      </div>
      {posting.packageFiles.length ? (
        posting.packageFiles.map((file) => (
          <div className="file-row" key={file.filename}>
            <FileText size={14} color="#8a8c92" />
            <span title={file.filename}>{file.filename}</span>
            <small>{Math.max(1, Math.round(file.size / 1024))} KB</small>
            <a className="btn btn--sm" href={artifactUrl(file.url)} target="_blank" rel="noreferrer">
              Open
            </a>
            <button
              type="button"
              className="btn btn--sm"
              onClick={() => onReveal(posting, 'file', file.filename)}
              title="Show this file in the file manager"
            >
              <FolderOpen size={12} />
            </button>
          </div>
        ))
      ) : (
        <p className="drawer__empty">
          No CV or cover letter generated for this company yet. Use Generate package above; it
          builds the CV and renders an existing humanized cover-letter draft if one exists.
        </p>
      )}
      <div style={{ display: 'flex', gap: 6, marginTop: 8, flexWrap: 'wrap' }}>
        <button type="button" className="btn btn--sm" onClick={() => onReveal(posting, 'output')}>
          <FolderOpen size={12} /> Open output folder
        </button>
        <button
          type="button"
          className="btn btn--sm"
          onClick={() => copy(posting.reportPath || posting.jdPath || outputFolder)}
        >
          <Copy size={12} /> Copy path
        </button>
      </div>

      {canShowDoc ? (
        <>
          <div className="section-title">
            <span>Document</span>
          </div>
          <button type="button" className="report-toggle" onClick={toggleDoc} aria-expanded={docOpen}>
            <span>{docLabel} — {posting.reportFile || posting.jdPath.split('/').pop()}</span>
            {docOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          </button>
          {posting.duplicateReports?.length ? (
            <p className="drawer__note">
              {posting.duplicateReports.length} earlier evaluation
              {posting.duplicateReports.length === 1 ? '' : 's'} of the same posting:{' '}
              {posting.duplicateReports
                .map((report) => `#${String(report.reportNumber).padStart(3, '0')} · ${report.score ?? '—'}/5 · ${report.date}`)
                .join(' · ')}
            </p>
          ) : null}
          {docOpen ? (
            docLoading ? (
              <p className="drawer__empty">Loading…</p>
            ) : docError ? (
              <p className="drawer__empty">{docError}</p>
            ) : doc ? (
              <Markdown source={doc} />
            ) : null
          ) : null}
        </>
      ) : null}

      <div className="section-title">
        <span>Notes</span>
      </div>
      <div className="notes">
        <textarea
          value={notes}
          placeholder="Recruiter name, follow-up date, anything worth remembering."
          onChange={(event) => setNotes(event.target.value)}
        />
        <div className="notes__foot">
          <span className="notes__hint">Saved to the tracker row, not a separate file.</span>
          <button
            type="button"
            className="btn btn--sm"
            disabled={saving || notes === posting.notes}
            onClick={saveNotes}
          >
            {saving ? 'Saving…' : 'Save notes'}
          </button>
        </div>
      </div>

      {posting.status ? (
        <p className="notes__hint" style={{ marginTop: 12 }}>
          Tracker row #{posting.trackerId}
        </p>
      ) : (
        <p className="notes__hint" style={{ marginTop: 12 }}>
          No tracker row yet — the first status change creates one.
        </p>
      )}
    </aside>
  );
}
