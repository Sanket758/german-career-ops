import { useEffect, useState } from 'react';

/** Viewport width in pixels, updated on resize. */
export function useViewport(): number {
  const [width, setWidth] = useState(() => (typeof window === 'undefined' ? 1440 : window.innerWidth));
  useEffect(() => {
    const onResize = () => setWidth(window.innerWidth);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  return width;
}

/**
 * Editorial caps for dense rows. Long values are ellipsised in the DOM, not
 * only in CSS, so a clipped line never extends past the canvas edge at narrow
 * widths. The detail panel always holds the full value.
 */
export function rowCaps(width: number): { role: number; company: number; archetype: number } {
  if (width <= 760) return { role: 30, company: 38, archetype: 28 };
  if (width <= 1100) return { role: 44, company: 50, archetype: 36 };
  return { role: 72, company: 64, archetype: 48 };
}
