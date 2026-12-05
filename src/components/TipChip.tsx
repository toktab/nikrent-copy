import { useState, type ReactNode } from 'react';

/**
 * Coloured chips that explain themselves at the pointer (the user,
 * 2026-12-05): whatever can be hovered is already coloured, so nobody has to
 * hunt for it, and the explanation hangs right above the mouse instead of in
 * a box somewhere else on the window. Shared by დათვლა and the drawing info.
 */

/** What the floating explanation says and where the pointer is. */
export interface Tip {
  text: string;
  x: number;
  y: number;
}

/** One window's floating explanation: `show` for the chips, `tip` to draw. */
export function useFloatTip() {
  const [tip, setTip] = useState<Tip | null>(null);
  return { tip, show: setTip, hide: () => setTip(null) };
}

/** Fixed to the viewport, above the pointer; it never takes the mouse itself. */
export function FloatTip({ tip }: { tip: Tip | null }) {
  if (!tip) return null;
  return (
    <div className="calc-float" role="tooltip" style={{ left: tip.x, top: tip.y }}>
      {tip.text}
    </div>
  );
}

/** Mouse and keyboard handlers that show `text` at the pointer (or over the element when focused). */
export function tipHandlers(text: string, show: (t: Tip | null) => void) {
  const at = (x: number, y: number) => show({ text, x, y });
  return {
    onMouseEnter: (e: React.MouseEvent) => at(e.clientX, e.clientY),
    onMouseMove: (e: React.MouseEvent) => at(e.clientX, e.clientY),
    onMouseLeave: () => show(null),
    onFocus: (e: React.FocusEvent<HTMLElement>) => {
      // From the keyboard there is no pointer: hang it over the element itself.
      const r = e.currentTarget.getBoundingClientRect();
      at(r.left + r.width / 2, r.top);
    },
    onBlur: () => show(null),
  };
}

/** Green - a rule or what the program worked out; amber - a count read off the plan; blue - a plain label. */
export type ChipKind = 'rule' | 'count' | 'label';

export function TipChip({
  kind,
  tip,
  show,
  children,
}: {
  kind: ChipKind;
  tip?: string;
  show: (t: Tip | null) => void;
  children: ReactNode;
}) {
  if (!tip) return <span className={`calc-chip ${kind} plain`}>{children}</span>;
  return (
    <span className={`calc-chip ${kind}`} tabIndex={0} aria-label={`${String(children)}: ${tip}`} {...tipHandlers(tip, show)}>
      {children}
    </span>
  );
}
