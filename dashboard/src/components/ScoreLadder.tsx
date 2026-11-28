import type { Posting } from '../types';

interface Props {
  postings: Posting[];
  selectedId: string | null;
  onSelect: (id: string) => void;
}

/**
 * The signature element: every evaluated role placed on the 1–5 score axis,
 * with the 4.0 apply line. Each dot is a posting; clicking it opens that role.
 * Positions are deterministic so the ladder does not reshuffle between loads.
 */
export default function ScoreLadder({ postings, selectedId, onSelect }: Props) {
  const evaluated = postings.filter((posting) => posting.origin !== 'tracker' && posting.score !== null);
  const width = 4; // axis 1 → 5
  const slots = new Map<string, number>();

  const dots = evaluated.map((posting) => {
    const score = posting.score as number;
    const left = Math.min(100, Math.max(0, ((score - 1) / width) * 100));
    const bucket = score.toFixed(1);
    const slot = slots.get(bucket) ?? 0;
    slots.set(bucket, slot + 1);
    // Four stacked rows keep the dense 3.0–4.5 band readable.
    const bottom = 6 + (slot % 4) * 13;
    return { posting, left, bottom };
  });

  const above = evaluated.filter((posting) => (posting.score as number) >= 4).length;

  return (
    <section className="ladder" aria-label="Score distribution">
      <div className="ladder__head">
        <span>
          <strong>{evaluated.length}</strong> roles scored · <strong>{above}</strong> at or above the
          apply line
        </span>
        <div className="ladder__key">
          <span>
            <i /> apply (4.0+)
          </span>
          <span>
            <i className="pass" /> below
          </span>
        </div>
      </div>
      <div className="ladder__plot">
        {evaluated.length > 0 ? (
          <div
            className="ladder__threshold"
            style={{ left: `${((4 - 1) / width) * 100}%` }}
            aria-hidden="true"
          >
            <span>4.0</span>
          </div>
        ) : null}
        {dots.map(({ posting, left, bottom }) => (
          <button
            key={posting.id}
            type="button"
            className="ladder__dot"
            data-band={posting.band}
            data-selected={posting.id === selectedId}
            style={{ left: `${left}%`, bottom: `${bottom}px` }}
            title={`${posting.company} — ${posting.role} · ${posting.score}/5`}
            aria-label={`${posting.company}, ${posting.role}, score ${posting.score}`}
            onClick={() => onSelect(posting.id)}
          />
        ))}
      </div>
      <div className="ladder__ticks" aria-hidden="true">
        {[1, 2, 3, 4, 5].map((tick) => (
          <span key={tick}>{tick}.0</span>
        ))}
      </div>
    </section>
  );
}
