import { useCallback, useRef, useState } from 'react';
import { X } from 'lucide-react';

export type ToastTone = 'info' | 'ok' | 'error';

export interface ToastItem {
  id: number;
  message: string;
  tone: ToastTone;
}

export function useToasts() {
  const [items, setItems] = useState<ToastItem[]>([]);
  const nextId = useRef(1);
  const timers = useRef<Map<number, number>>(new Map());

  const dismiss = useCallback((id: number) => {
    setItems((current) => current.filter((item) => item.id !== id));
    const timer = timers.current.get(id);
    if (timer) window.clearTimeout(timer);
    timers.current.delete(id);
  }, []);

  const push = useCallback(
    (message: string, tone: ToastTone = 'info') => {
      const id = nextId.current++;
      setItems((current) => [...current.slice(-2), { id, message, tone }]);
      const timer = window.setTimeout(() => {
        setItems((current) => current.filter((item) => item.id !== id));
        timers.current.delete(id);
      }, 4200);
      timers.current.set(id, timer);
    },
    [],
  );

  return { items, push, dismiss };
}

export default function Toasts({
  items,
  onDismiss,
}: {
  items: ToastItem[];
  onDismiss: (id: number) => void;
}) {
  if (!items.length) return null;
  return (
    <div className="toasts" role="status" aria-live="polite">
      {items.map((item) => (
        <div
          key={item.id}
          className={`toast ${item.tone === 'error' ? 'toast--error' : item.tone === 'ok' ? 'toast--ok' : ''}`}
        >
          <span>{item.message}</span>
          <button type="button" className="icon-btn" aria-label="Dismiss" onClick={() => onDismiss(item.id)}>
            <X size={13} />
          </button>
        </div>
      ))}
    </div>
  );
}
