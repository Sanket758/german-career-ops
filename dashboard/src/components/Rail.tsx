import { HelpCircle, ListFilter, Radar, Table2, UserRound } from 'lucide-react';

export type View = 'queue' | 'tracker' | 'scans' | 'profile';

interface RailProps {
  view: View;
  onNavigate: (view: View) => void;
  untriaged: number;
  onShowKeys: () => void;
}

const NAV: Array<{ view: View; label: string; icon: typeof ListFilter }> = [
  { view: 'queue', label: 'Queue', icon: ListFilter },
  { view: 'tracker', label: 'Applications', icon: Table2 },
  { view: 'scans', label: 'Scans', icon: Radar },
  { view: 'profile', label: 'Profile', icon: UserRound },
];

/** The product's mark: four ascending scores cut by the apply line. */
function Mark() {
  return (
    <svg width="22" height="22" viewBox="0 0 22 22" aria-hidden="true">
      <rect x="1" y="14" width="3" height="6" rx="0.5" fill="#55555b" />
      <rect x="6" y="10" width="3" height="10" rx="0.5" fill="#8a8c92" />
      <rect x="11" y="7" width="3" height="13" rx="0.5" fill="#4a8ad6" />
      <rect x="16" y="3" width="3" height="17" rx="0.5" fill="#4a8ad6" />
      <line x1="0" y1="9" x2="22" y2="9" stroke="#4a8ad6" strokeWidth="1" opacity="0.7" />
    </svg>
  );
}

export default function Rail({ view, onNavigate, untriaged, onShowKeys }: RailProps) {
  return (
    <nav className="rail" aria-label="Primary">
      <div className="rail__mark" title="Career-Ops">
        <Mark />
      </div>
      <div className="rail__group">
        {NAV.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.view}
              type="button"
              className="rail__btn"
              aria-current={view === item.view ? 'page' : undefined}
              aria-label={item.label}
              title={item.label}
              onClick={() => onNavigate(item.view)}
            >
              <Icon size={18} strokeWidth={1.6} />
              {item.view === 'queue' && untriaged > 0 ? (
                <span className="rail__badge" aria-label={`${untriaged} untriaged`}>
                  {untriaged > 99 ? '99' : untriaged}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
      <div className="rail__spacer" />
      <div className="rail__sep" />
      <button
        type="button"
        className="rail__btn"
        aria-label="Keyboard shortcuts"
        title="Keyboard shortcuts"
        onClick={onShowKeys}
      >
        <HelpCircle size={18} strokeWidth={1.6} />
      </button>
    </nav>
  );
}
