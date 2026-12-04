import { useCallback, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useDisclosure, useEscape, useUnsavedChanges } from './hooks.js';
import Button from './Button.jsx';

/**
 * Bootstrap modal (legacy markup) rendered in a portal: Esc / backdrop click close it,
 * focus moves into the dialog, body scroll is locked while open.
 */
export function Modal({ open, onClose, title, size, children, footer, centered = true, closeOnBackdrop = true }) {
  const dialogRef = useRef(null);
  const close = useCallback(() => onClose?.(), [onClose]);
  useEscape(close, open);

  useEffect(() => {
    if (!open) return undefined;
    const prev = document.activeElement;
    document.body.classList.add('modal-open');
    dialogRef.current?.focus();
    return () => {
      document.body.classList.remove('modal-open');
      prev?.focus?.();
    };
  }, [open]);

  if (!open) return null;
  return createPortal(
    <>
      <div
        className="modal fade show"
        style={{ display: 'block' }}
        role="dialog"
        aria-modal="true"
        aria-label={typeof title === 'string' ? title : undefined}
        onMouseDown={(e) => closeOnBackdrop && e.target === e.currentTarget && close()}
      >
        <div
          className={`modal-dialog ui-modal-dialog${centered ? ' modal-dialog-centered' : ''}${size ? ` modal-${size}` : ''}`}
          ref={dialogRef}
          tabIndex={-1}
        >
          <div className="modal-content">
            {title && (
              <div className="modal-header">
                <p className="modal-title">{title}</p>
                <button type="button" className="btn-close" aria-label="Close" onClick={close} />
              </div>
            )}
            <div className="modal-body">{children}</div>
            {footer && <div className="modal-footer">{footer}</div>}
          </div>
        </div>
      </div>
      <div className="modal-backdrop fade show ui-modal-backdrop" />
    </>,
    document.body
  );
}

/** Yes/No confirmation built on Modal. `danger` styles the confirm button red. */
export function ConfirmDialog({
  open,
  title = 'Are you sure?',
  message,
  confirmText = 'Confirm',
  cancelText = 'Cancel',
  danger = false,
  loading = false,
  onConfirm,
  onCancel,
}) {
  return (
    <Modal
      open={open}
      onClose={onCancel}
      title={title}
      footer={
        <>
          <Button variant="cancel" onClick={onCancel} disabled={loading}>
            {cancelText}
          </Button>
          <Button variant={danger ? 'danger' : 'primary'} onClick={onConfirm} loading={loading}>
            {confirmText}
          </Button>
        </>
      }
    >
      <p className="mb-0 fs-13">{message}</p>
    </Modal>
  );
}

/**
 * Legacy header dropdown (`.dropdown` + `.dropdown-menu`): toggles on click, closes on outside
 * click / Esc, animates in. `trigger` gets ({ open, toggle }); `children` may be a function of ({ close }).
 */
export function Dropdown({ trigger, children, className = '', menuClassName = 'dropdown-menu-right dropdown-menu-arrow' }) {
  const [open, setOpen, ref] = useDisclosure();
  const toggle = () => setOpen((o) => !o);
  const close = () => setOpen(false);
  return (
    <div className={`dropdown ${className}${open ? ' show' : ''}`} ref={ref}>
      {trigger({ open, toggle })}
      {open && (
        <div className={`dropdown-menu show ui-menu-enter ${menuClassName}`}>
          {typeof children === 'function' ? children({ close }) : children}
        </div>
      )}
    </div>
  );
}

/**
 * Warns before leaving a page with unsaved input: browser prompt on reload/close, ConfirmDialog on in-app navigation.
 *   <UnsavedChangesPrompt when={dirty && !saving} />
 */
export function UnsavedChangesPrompt({
  when,
  title = 'Discard changes?',
  message = 'You have unsaved changes. Leave without saving?',
}) {
  const blocker = useUnsavedChanges(when);
  return (
    <ConfirmDialog
      open={blocker.state === 'blocked'}
      title={title}
      message={message}
      confirmText="Leave page"
      cancelText="Stay"
      onConfirm={() => blocker.proceed?.()}
      onCancel={() => blocker.reset?.()}
    />
  );
}
