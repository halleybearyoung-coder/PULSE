import { X } from 'lucide-react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { cls } from '../../lib/format';
import { useEscape } from '../ui';

export interface NavItem<T extends string> {
  id: T;
  label: string;
  danger?: boolean;
  icon?: ReactNode;
}

/** Full-screen settings shell shared by user and server settings. */
export function SettingsLayout<T extends string>({
  sections,
  active,
  onSelect,
  onClose,
  children,
  footer,
}: {
  sections: { title?: string; items: NavItem<T>[] }[];
  active: T;
  onSelect: (id: T) => void;
  onClose: () => void;
  children: ReactNode;
  /** Small print under the menu. */
  footer?: ReactNode;
}) {
  useEscape(onClose);
  return createPortal(
    <div className="settings">
      <nav className="settings-nav">
        <div className="settings-nav-inner">
          {sections.map((s, i) => (
            <div key={i} className="settings-nav-section">
              {s.title && <h5>{s.title}</h5>}
              {s.items.map((it) => (
                <button key={it.id} className={cls('settings-nav-item', active === it.id && 'active', it.danger && 'danger')} onClick={() => onSelect(it.id)}>
                  <span>{it.label}</span>
                  {it.icon}
                </button>
              ))}
            </div>
          ))}
          {footer && <div className="settings-nav-foot">{footer}</div>}
        </div>
      </nav>
      <main className="settings-content">
        <div className="settings-content-inner">{children}</div>
        <div className="settings-close">
          <button className="icon-btn round" onClick={onClose} aria-label="Close settings">
            <X size={20} />
          </button>
          <span>ESC</span>
        </div>
      </main>
    </div>,
    document.body,
  );
}

export function SaveBar({ visible, onReset, onSave, busy }: { visible: boolean; onReset: () => void; onSave: () => void; busy?: boolean }) {
  return (
    <div className={cls('save-bar', visible && 'visible')}>
      <span>Careful — you have unsaved changes!</span>
      <button className="btn ghost small" onClick={onReset}>
        Reset
      </button>
      <button className="btn success small" onClick={onSave} disabled={busy}>
        Save Changes
      </button>
    </div>
  );
}
