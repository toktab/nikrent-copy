import {
  cloneElement,
  isValidElement,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react';
import { Icon, type IconName } from './Icon';

/**
 * A popover menu.
 *
 * This exists so the toolbar can stop being the only place a setting can live.
 * Six display toggles and eleven file actions were parked permanently in the
 * header because there was nowhere else to put them; almost none of them are
 * touched twice in a session, and together they were what made the header wrap.
 *
 * Positioned `fixed` from the trigger's measured rect so a toolbar that scrolls
 * horizontally on a narrow window cannot clip the menu it opened.
 */

interface MenuProps {
  /** The control that opens it. Given `open` so it can show a pressed state. */
  trigger: (open: boolean) => ReactElement<Record<string, unknown>>;
  /** Which edge of the menu lines up with the trigger. */
  align?: 'left' | 'right';
  /** Opens upward - for a trigger at the foot of the window (the status bar). */
  up?: boolean;
  children: ReactNode | ((close: () => void) => ReactNode);
}

export function Menu({ trigger, align = 'left', up = false, children }: MenuProps) {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLSpanElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top?: number; bottom?: number; left?: number; right?: number; maxHeight?: number; overflowY?: 'auto' } | null>(null);

  const close = useCallback(() => setOpen(false), []);

  useLayoutEffect(() => {
    if (!open) {
      setPos(null);
      return;
    }
    const r = anchor.current?.getBoundingClientRect();
    if (!r) return;
    // Upward, never past the top of the window: a long list scrolls instead.
    const v = up
      ? { bottom: window.innerHeight - r.top + 6, maxHeight: Math.max(120, r.top - 12), overflowY: 'auto' as const }
      : { top: r.bottom + 6 };
    setPos(
      align === 'right'
        ? { ...v, right: Math.max(window.innerWidth - r.right, 8) }
        : { ...v, left: Math.max(r.left, 8) },
    );
  }, [open, align, up]);

  // Kept on screen once its width is known: right-aligned under a button near
  // the left of a narrow window, the ჭანჭიკები menu opened 64 px past the
  // left edge with its row names cut off (the test report, 2026-12-17).
  useLayoutEffect(() => {
    if (!open || !pos || !panel.current) return;
    const box = panel.current.getBoundingClientRect();
    if (box.left < 8 && pos.right !== undefined) {
      setPos({ ...pos, right: undefined, left: 8 });
    } else if (box.right > window.innerWidth - 8 && pos.left !== undefined && pos.left > 8) {
      setPos({ ...pos, left: Math.max(8, window.innerWidth - 8 - box.width) });
    }
  }, [open, pos]);

  // A menu that survives a click elsewhere, Escape, or the window moving under
  // it would be a menu the user has to dismiss on purpose. None of them are
  // worth that.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!anchor.current?.contains(t) && !panel.current?.contains(t)) close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        close();
        (anchor.current?.firstElementChild as HTMLElement | null)?.focus();
      }
    };
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', close);
    return () => {
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', close);
    };
  }, [open, close]);

  // The first item takes focus on open, so the menu is usable from the keyboard
  // alone rather than only by pointer.
  useEffect(() => {
    if (!open || !pos) return;
    const first = panel.current?.querySelector<HTMLElement>('.menu-item:not(:disabled)');
    first?.focus();
  }, [open, pos]);

  const el = trigger(open);

  return (
    <span className="menu-anchor" ref={anchor}>
      {cloneElement(el, {
        onClick: (e: React.MouseEvent) => {
          (el.props.onClick as ((e: React.MouseEvent) => void) | undefined)?.(e);
          setOpen((v) => !v);
        },
        'aria-expanded': open,
        'aria-haspopup': 'menu',
      })}
      {open && pos && (
        <div className="menu" role="menu" ref={panel} style={{ position: 'fixed', ...pos }}>
          {typeof children === 'function' ? children(close) : children}
        </div>
      )}
    </span>
  );
}

interface ItemProps {
  children: ReactNode;
  onClick?: () => void;
  /** Renders a tick — for menu entries that are toggles rather than actions. */
  on?: boolean;
  icon?: IconName;
  /** Keyboard shortcut, shown right-aligned. */
  trail?: ReactNode;
  danger?: boolean;
  disabled?: boolean;
  title?: string;
}

export function MenuItem({
  children,
  onClick,
  on,
  icon,
  trail,
  danger,
  disabled,
  title,
}: ItemProps) {
  const toggle = on !== undefined;
  const cls = `menu-item${on ? ' on' : ''}${danger ? ' danger' : ''}`;
  const body = (
    <>
      {icon && <Icon name={icon} size={14} />}
      <span>{children}</span>
      {(trail || toggle) && (
        <span className="trail">{trail ?? (on ? <Icon name="check" size={13} /> : null)}</span>
      )}
    </>
  );
  // A trail that is an element can hold a button of its own (the ჭანჭიკები
  // rows' eye), and a <button> inside a <button> is invalid HTML - React warns
  // and browsers may hoist the inner one out. Such a row is a focusable div
  // that answers Enter / Space like a button does.
  if (isValidElement(trail) && !disabled) {
    return (
      <div
        className={cls}
        role={toggle ? 'menuitemcheckbox' : 'menuitem'}
        aria-checked={toggle ? on : undefined}
        tabIndex={0}
        title={title}
        onClick={onClick}
        onKeyDown={(e) => {
          if (e.target !== e.currentTarget) return;
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onClick?.();
          }
        }}
      >
        {body}
      </div>
    );
  }
  return (
    <button
      type="button"
      className={`menu-item${on ? ' on' : ''}${danger ? ' danger' : ''}`}
      role={toggle ? 'menuitemcheckbox' : 'menuitem'}
      aria-checked={toggle ? on : undefined}
      disabled={disabled}
      title={title}
      onClick={onClick}
    >
      {body}
    </button>
  );
}

export function MenuLabel({ children }: { children: ReactNode }) {
  return <div className="menu-label">{children}</div>;
}

export function MenuSep() {
  return <div className="menu-sep" role="separator" />;
}
