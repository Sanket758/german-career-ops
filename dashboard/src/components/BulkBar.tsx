import { useState } from 'react';
import { Activity, Check, FileText, X } from 'lucide-react';
import type { CanonicalStatus } from '../types';

export interface BulkAction {
  status: CanonicalStatus;
  reason: string;
  label: string;
  tone?: 'primary' | 'danger';
}

interface Props {
  count: number;
  busy: boolean;
  onClear: () => void;
  onExit: () => void;
  onStatus: (action: BulkAction) => void;
  onLiveness: () => void;
  onPackages: () => void;
}

export default function BulkBar({
  count,
  busy,
  onClear,
  onExit,
  onStatus,
  onLiveness,
  onPackages,
}: Props) {
  const [confirming, setConfirming] = useState<BulkAction | null>(null);

  return (
    <div className="bulkbar" role="region" aria-label="Bulk triage">
      <span className="bulkbar__count">
        <b>{count}</b> selected
      </span>
      {confirming ? (
        <div className="bulkbar__confirm">
          <span>
            Apply <b>{confirming.label}</b> to {count} posting{count === 1 ? '' : 's'}?
          </span>
          <button
            type="button"
            className="btn btn--sm btn--primary"
            onClick={() => {
              onStatus(confirming);
              setConfirming(null);
            }}
            disabled={busy || count === 0}
          >
            Apply to {count}
          </button>
          <button type="button" className="btn btn--sm" onClick={() => setConfirming(null)}>
            Cancel
          </button>
        </div>
      ) : (
        <>
          <button
            type="button"
            className="btn btn--sm"
            disabled={busy}
            onClick={() => setConfirming({ status: 'Applied', reason: '', label: 'Mark applied' })}
          >
            <Check size={12} /> Mark applied
          </button>
          <button
            type="button"
            className="btn btn--sm"
            disabled={busy}
            onClick={() =>
              setConfirming({ status: 'SKIP', reason: 'Not relevant', label: 'Not relevant' })
            }
          >
            Not relevant
          </button>
          <button
            type="button"
            className="btn btn--sm"
            disabled={busy}
            onClick={() =>
              setConfirming({
                status: 'Discarded',
                reason: 'No longer available',
                label: 'No longer available',
              })
            }
          >
            No longer available
          </button>
          <span className="bulkbar__sep" />
          <button type="button" className="btn btn--sm" disabled={busy} onClick={onLiveness}>
            <Activity size={12} /> Check liveness
          </button>
          <button type="button" className="btn btn--sm" disabled={busy} onClick={onPackages}>
            <FileText size={12} /> Generate packages
          </button>
          <button type="button" className="btn btn--sm btn--ghost" onClick={onClear} disabled={busy}>
            Clear
          </button>
        </>
      )}
      <button
        type="button"
        className="icon-btn bulkbar__close"
        onClick={onExit}
        aria-label="Exit selection mode"
        title="Exit selection mode"
      >
        <X size={14} />
      </button>
    </div>
  );
}
