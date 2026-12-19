import { ArrowLeft, Bot, Crown, Gem, Sparkles, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type CSSProperties, type MouseEvent } from 'react';
import { createPortal } from 'react-dom';
import { colorFor, initials } from '../lib/id';
import { cls, formatShortDate } from '../lib/format';
import { PREMIUM_NAME } from '../lib/premium';
import { isLila, LILA_NAME, LILA_RED } from '../lib/lila';
import { showList } from '../state/actions';
import { useStore } from '../state/store';
import type { Badge, Presence, Server, User } from '../types';

// ── Avatar ────────────────────────────────────────────

export function Avatar({
  user,
  size = 40,
  presence,
  speaking,
  onClick,
  className,
}: {
  user: Pick<User, 'id' | 'displayName' | 'avatarUrl'> & { presence?: Presence };
  size?: number;
  presence?: boolean;
  speaking?: boolean;
  onClick?: (e: MouseEvent<HTMLDivElement>) => void;
  className?: string;
}) {
  const dot = Math.max(10, Math.round(size * 0.32));
  return (
    <div
      className={cls('avatar', speaking && 'speaking', onClick && 'clickable', className)}
      style={{ width: size, height: size, '--dot': `${dot}px` } as CSSProperties}
      onClick={onClick}
    >
      {user.avatarUrl ? (
        <img src={user.avatarUrl} alt="" draggable={false} />
      ) : (
        <div className="avatar-fallback" style={{ background: colorFor(user.id), fontSize: Math.max(10, size * 0.38) }}>
          {initials(user.displayName)}
        </div>
      )}
      {presence && user.presence && <PresenceDot presence={user.presence} />}
    </div>
  );
}

export function PresenceDot({ presence, inline }: { presence: Presence | 'invisible'; inline?: boolean }) {
  return <span className={cls('presence', `presence-${presence}`, inline && 'inline')} title={presenceLabel(presence)} />;
}

export function presenceLabel(p: Presence | 'invisible') {
  return { online: 'Online', idle: 'Idle', dnd: 'Do Not Disturb', offline: 'Offline', invisible: 'Invisible' }[p];
}

export function ServerIcon({ server, size = 48 }: { server: Pick<Server, 'id' | 'name' | 'iconUrl'>; size?: number }) {
  return server.iconUrl ? (
    <img className="server-icon" src={server.iconUrl} alt="" style={{ width: size, height: size }} draggable={false} />
  ) : (
    <div className="server-icon fallback" style={{ width: size, height: size, background: colorFor(server.id), fontSize: size * 0.34 }}>
      {initials(server.name)}
    </div>
  );
}

/** The blue verified check. Only Firebase itself can give someone the 'verified' badge. */
export function VerifiedMark({ user, size = 16 }: { user: Pick<User, 'badges'> | undefined | null; size?: number }) {
  if (!user?.badges?.includes('verified')) return null;
  return <CheckMark color="#1d9bf0" label="Verified" size={size} />;
}

/** The red Lila Bringhurst check (from a developer code). */
export function LilaMark({ user, size = 16 }: { user: Pick<User, 'lilaSince'> | undefined | null; size?: number }) {
  if (!isLila(user)) return null;
  return <CheckMark color={LILA_RED} label={LILA_NAME} size={size} className="lila-mark" />;
}

/** Every check that goes after a name: Verified (blue) and Lila Bringhurst (red). */
export function NameMarks({ user, size = 16 }: { user: Pick<User, 'badges' | 'lilaSince'> | undefined | null; size?: number }) {
  return (
    <>
      <VerifiedMark user={user} size={size} />
      <LilaMark user={user} size={size} />
    </>
  );
}

function CheckMark({ color, label, size, className }: { color: string; label: string; size: number; className?: string }) {
  return (
    <span className={cls('verified-mark', className)} data-tip={label} aria-label={label} role="img">
      <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true">
        <rect width="16" height="16" rx="3.5" fill={color} />
        <path d="M4.2 8.3 6.9 11 11.9 5.4" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </span>
  );
}

export function BadgeIcons({ user, serverOwner }: { user: User; serverOwner?: boolean }) {
  const badges: { key: Badge | 'lila'; icon: ReactNode; label: string }[] = [];
  if (serverOwner) badges.push({ key: 'owner', icon: <Crown size={16} />, label: 'Server Owner' });
  for (const b of user.badges) {
    if (b === 'premium')
      badges.push({ key: b, icon: <Gem size={16} />, label: user.premiumSince ? `${PREMIUM_NAME} since ${formatShortDate(user.premiumSince)}` : PREMIUM_NAME });
    if (b === 'early') badges.push({ key: b, icon: <Sparkles size={16} />, label: 'Early Supporter' });
    if (b === 'bot') badges.push({ key: b, icon: <Bot size={16} />, label: 'Bot' });
    if (b === 'verified') badges.push({ key: b, icon: <VerifiedMark user={user} />, label: 'Verified' });
  }
  if (isLila(user)) badges.push({ key: 'lila', icon: <LilaMark user={user} />, label: `${LILA_NAME} since ${formatShortDate(user.lilaSince!)}` });
  if (!badges.length) return null;
  return (
    <div className="badges">
      {badges.map((b) => (
        <span key={b.key} className={`badge badge-${b.key}`} data-tip={b.label}>
          {b.icon}
        </span>
      ))}
    </div>
  );
}

// ── Modal ─────────────────────────────────────────────

export function Modal({
  children,
  onClose,
  className,
  title,
  subtitle,
}: {
  children: ReactNode;
  onClose: () => void;
  className?: string;
  title?: ReactNode;
  subtitle?: ReactNode;
}) {
  useEscape(onClose);
  return createPortal(
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={cls('modal', className)} role="dialog" aria-modal="true">
        <button className="modal-close icon-btn" onClick={onClose} aria-label="Close">
          <X size={20} />
        </button>
        {title && (
          <div className="modal-head">
            <h2>{title}</h2>
            {subtitle && <p>{subtitle}</p>}
          </div>
        )}
        {children}
      </div>
    </div>,
    document.body,
  );
}

export function useEscape(fn: () => void, active = true) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        ref.current();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active]);
}

export function useClickOutside(ref: React.RefObject<HTMLElement | null>, fn: () => void, active = true) {
  const cb = useRef(fn);
  cb.current = fn;
  useEffect(() => {
    if (!active) return;
    const onDown = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) cb.current();
    };
    // Defer so the click that opened the popover doesn't immediately close it.
    const t = setTimeout(() => window.addEventListener('pointerdown', onDown), 0);
    return () => {
      clearTimeout(t);
      window.removeEventListener('pointerdown', onDown);
    };
  }, [ref, active]);
}

// ── Popover (fixed, clamped to viewport) ──────────────

export function Popover({
  x,
  y,
  children,
  onClose,
  className,
  align = 'start',
}: {
  x: number;
  y: number;
  children: ReactNode;
  onClose: () => void;
  className?: string;
  align?: 'start' | 'end' | 'above';
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  useClickOutside(ref, onClose);
  useEscape(onClose);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const { width, height } = el.getBoundingClientRect();
    const pad = 8;
    let left = align === 'end' ? x - width : x;
    let top = align === 'above' ? y - height : y;
    left = Math.max(pad, Math.min(left, window.innerWidth - width - pad));
    top = Math.max(pad, Math.min(top, window.innerHeight - height - pad));
    setPos({ left, top });
  }, [x, y, align]);
  return createPortal(
    <div ref={ref} className={cls('popover', className)} style={pos ? { left: pos.left, top: pos.top } : { left: -9999, top: -9999 }}>
      {children}
    </div>,
    document.body,
  );
}

export interface MenuItem {
  label: string;
  icon?: ReactNode;
  onClick: () => void;
  danger?: boolean;
  hint?: string;
}

export function Menu({ items, onClose, x, y, align }: { items: (MenuItem | 'sep')[]; onClose: () => void; x: number; y: number; align?: 'start' | 'end' | 'above' }) {
  return (
    <Popover x={x} y={y} onClose={onClose} className="menu" align={align}>
      {items.map((it, i) =>
        it === 'sep' ? (
          <div key={i} className="menu-sep" />
        ) : (
          <button
            key={i}
            className={cls('menu-item', it.danger && 'danger')}
            onClick={() => {
              onClose();
              it.onClick();
            }}
          >
            <span>
              {it.label}
              {it.hint && <small>{it.hint}</small>}
            </span>
            {it.icon}
          </button>
        ),
      )}
    </Popover>
  );
}

// ── Misc ──────────────────────────────────────────────

export function Toasts() {
  const toasts = useStore((s) => s.toasts);
  return createPortal(
    <div className="toasts" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast toast-${t.tone}`}>
          {t.text}
        </div>
      ))}
    </div>,
    document.body,
  );
}

export function Spinner({ size = 20 }: { size?: number }) {
  return <span className="spinner" style={{ width: size, height: size }} />;
}

export function IconButton({
  children,
  label,
  onClick,
  active,
  danger,
  className,
  disabled,
}: {
  children: ReactNode;
  label: string;
  onClick?: (e: MouseEvent<HTMLButtonElement>) => void;
  active?: boolean;
  danger?: boolean;
  className?: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      className={cls('icon-btn', active && 'active', danger && 'danger', className)}
      onClick={onClick}
      aria-label={label}
      data-tip={label}
      disabled={disabled}
    >
      {children}
    </button>
  );
}

/** Global hover tooltips for anything with a data-tip attribute. */
export function TooltipLayer() {
  const [tip, setTip] = useState<{ text: string; rect: DOMRect; side: 'top' | 'right' } | null>(null);
  useEffect(() => {
    let current: Element | null = null;
    const over = (e: Event) => {
      const el = (e.target as Element | null)?.closest?.('[data-tip]') ?? null;
      if (el === current) return;
      current = el;
      if (!el) return setTip(null);
      const text = el.getAttribute('data-tip');
      if (!text) return setTip(null);
      const side = el.getAttribute('data-tip-side') === 'right' ? 'right' : 'top';
      setTip({ text, rect: el.getBoundingClientRect(), side });
    };
    const clear = () => {
      current = null;
      setTip(null);
    };
    document.addEventListener('pointerover', over);
    document.addEventListener('pointerdown', clear);
    window.addEventListener('scroll', clear, true);
    return () => {
      document.removeEventListener('pointerover', over);
      document.removeEventListener('pointerdown', clear);
      window.removeEventListener('scroll', clear, true);
    };
  }, []);
  if (!tip) return null;
  const style: CSSProperties =
    tip.side === 'right'
      ? { left: tip.rect.right + 12, top: tip.rect.top + tip.rect.height / 2, transform: 'translateY(-50%)' }
      : { left: tip.rect.left + tip.rect.width / 2, top: tip.rect.top - 8, transform: 'translate(-50%, -100%)' };
  return createPortal(
    <div className={`tooltip tooltip-${tip.side}`} style={style}>
      {tip.text}
    </div>,
    document.body,
  );
}

export function Field({ label, children, hint, error }: { label: string; children: ReactNode; hint?: ReactNode; error?: ReactNode }) {
  return (
    <label className="field">
      <span className="field-label">
        {label}
        {error && <em className="field-error"> — {error}</em>}
      </span>
      {children}
      {hint && <span className="field-hint">{hint}</span>}
    </label>
  );
}

/** Phones: back from a chat to the list of chats and channels. Hidden on wider screens. */
export function MobileBack({ floating }: { floating?: boolean }) {
  return (
    <button className={cls('icon-btn mobile-back', floating && 'floating')} onClick={showList} aria-label="Back">
      <ArrowLeft size={20} />
    </button>
  );
}
