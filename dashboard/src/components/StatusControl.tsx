import { useEffect, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import type { CanonicalStatus } from '../types';

const LABELS: Record<string, string> = {
  Evaluated: 'Evaluated',
  Applied: 'Applied',
  Responded: 'Responded',
  Interview: 'Interview',
  Offer: 'Offer',
  Rejected: 'Rejected',
  Discarded: 'No longer available',
  SKIP: 'Not relevant',
};

const PILL: Record<string, string> = {
  Evaluated: 'pill--untriaged',
  Applied: 'pill--applied',
  Responded: 'pill--responded',
  Interview: 'pill--interview',
  Offer: 'pill--offer',
  Rejected: 'pill--rejected',
  Discarded: 'pill--discarded',
  SKIP: 'pill--skip',
};

const QUICK: Array<{ status: CanonicalStatus; label: string; reason?: string }> = [
  { status: 'Applied', label: 'Mark applied' },
  { status: 'Discarded', label: 'No longer available', reason: 'No longer available' },
  { status: 'SKIP', label: 'Not relevant', reason: 'Not relevant' },
];

const REST: CanonicalStatus[] = ['Evaluated', 'Responded', 'Interview', 'Offer', 'Rejected', 'Discarded'];

interface Props {
  status: CanonicalStatus | null;
  onChange: (status: CanonicalStatus, reason?: string) => void;
  align?: 'left' | 'right';
  up?: boolean;
  disabled?: boolean;
}

export function statusLabel(status: CanonicalStatus | null): string {
  return status ? LABELS[status] || status : 'Untriaged';
}

export default function StatusControl({ status, onChange, align = 'left', up = false, disabled = false }: Props) {
  const [open, setOpen] = useState(false);
  const [openUp, setOpenUp] = useState(up);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const rect = ref.current?.getBoundingClientRect();
    setOpenUp(up || Boolean(rect && rect.bottom > window.innerHeight - 300));
    const onPointer = (event: MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, up]);

  const choose = (next: CanonicalStatus, reason?: string) => {
    setOpen(false);
    onChange(next, reason);
  };

  return (
    <div className="menu-wrap" ref={ref} onClick={(event) => event.stopPropagation()}>
      <button
        type="button"
        className={`pill ${status ? PILL[status] : 'pill--untriaged'}`}
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen((value) => !value)}
        title="Change application status"
      >
        <span className="pill__dot" />
        {statusLabel(status)}
        <ChevronDown size={11} style={{ marginLeft: 1, opacity: 0.7 }} />
      </button>

      {open ? (
        <div className={`menu ${align === 'right' ? 'menu--right' : ''} ${openUp ? 'menu--up' : ''}`} role="menu">
          <div className="menu__label">Triage</div>
          {QUICK.map((option) => (
            <button
              key={option.label}
              type="button"
              role="menuitem"
              className="menu__item"
              onClick={() => choose(option.status, option.reason)}
            >
              <span className={`pill ${PILL[option.status]}`} style={{ height: 18, padding: '0 6px' }}>
                {option.label}
              </span>
            </button>
          ))}
          <div className="menu__sep" />
          <div className="menu__label">Move to</div>
          {REST.map((option) => (
            <button
              key={option}
              type="button"
              role="menuitem"
              className="menu__item"
              onClick={() => choose(option)}
            >
              <span className={`pill ${PILL[option]}`} style={{ height: 18, padding: '0 6px' }}>
                {LABELS[option]}
              </span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
