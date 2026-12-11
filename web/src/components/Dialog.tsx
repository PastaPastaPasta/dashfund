import { useEffect, useRef, type ReactNode } from 'react';
import { Icon } from './Icon';

interface DialogProps {
  open: boolean;
  onClose(): void;
  title: string;
  subtitle?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  size?: 'md' | 'lg';
  /** Asked before closing while the person has unsaved input; return false to stay open. */
  confirmClose?: () => boolean;
}

/** A modal over the page. Closes on Escape, the close button, or a click outside. */
export function Dialog({ open, onClose, title, subtitle, children, footer, size = 'md', confirmClose }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const requestClose = () => {
    if (confirmClose && !confirmClose()) return;
    onClose();
  };

  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => {
      if (opener?.isConnected) opener.focus();
    };
  }, [open]);

  if (!open) return null;
  return (
    <dialog
      ref={ref}
      className="dialog"
      data-size={size}
      aria-labelledby="dialog-title"
      onCancel={(event) => {
        event.preventDefault();
        requestClose();
      }}
      onClick={(event) => {
        if (event.target === ref.current) requestClose();
      }}
    >
      <div className="dialog-box">
        <header className="dialog-head">
          <div>
            <h2 id="dialog-title">{title}</h2>
            {subtitle ? <p className="dialog-sub">{subtitle}</p> : null}
          </div>
          <button type="button" className="icon-btn" onClick={requestClose} aria-label="Close">
            <Icon name="close" />
          </button>
        </header>
        <div className="dialog-body">{children}</div>
        {footer ? <footer className="dialog-foot">{footer}</footer> : null}
      </div>
    </dialog>
  );
}
