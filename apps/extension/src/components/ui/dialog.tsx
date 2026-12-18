import { Dialog as BaseDialog } from '@base-ui/react/dialog';
import { X } from 'lucide-react';
import * as React from 'react';
import { cn } from './cn';

function Dialog(props: React.ComponentProps<typeof BaseDialog.Root>) {
  return <BaseDialog.Root data-slot="dialog" {...props} />;
}

function DialogTrigger(props: React.ComponentProps<typeof BaseDialog.Trigger>) {
  return <BaseDialog.Trigger data-slot="dialog-trigger" {...props} />;
}

function DialogOverlay({ className, ...props }: React.ComponentProps<typeof BaseDialog.Backdrop>) {
  return (
    <BaseDialog.Backdrop
      data-slot="dialog-overlay"
      className={cn(
        'tone-scrim-motion tone-modal-scrim fixed inset-0 bg-[var(--tone-scrim)]',
        className,
      )}
      style={{ zIndex: 'var(--tone-z-modal)' }}
      {...props}
    />
  );
}

function DialogContent({
  className,
  style,
  ...props
}: React.ComponentProps<typeof BaseDialog.Popup>) {
  return (
    <BaseDialog.Portal>
      <DialogOverlay />
      <BaseDialog.Popup
        data-slot="dialog-content"
        data-tone-glass-surface="true"
        className={cn(
          'tone-glass-floating tone-popup-motion tone-scrollbar tone-focus fixed top-1/2 left-1/2 grid max-h-[85dvh] w-[calc(100%-24px)] max-w-[380px] -translate-x-1/2 -translate-y-1/2 gap-4 overflow-y-auto rounded-[var(--tone-radius-xl)] border p-4 text-[var(--tone-ink)] [corner-shape:var(--tone-corner-shape)]',
          className,
        )}
        style={
          typeof style === 'function'
            ? (state) => ({
                zIndex: 'var(--tone-z-modal)',
                ...style(state),
              })
            : {
                zIndex: 'var(--tone-z-modal)',
                ...style,
              }
        }
        {...props}
      />
    </BaseDialog.Portal>
  );
}

function DialogTitle({ className, ...props }: React.ComponentProps<typeof BaseDialog.Title>) {
  return (
    <BaseDialog.Title
      data-slot="dialog-title"
      className={cn(
        'pr-7 text-[15px] font-semibold tracking-[var(--tone-tracking-heading)] text-[var(--tone-ink)]',
        className,
      )}
      {...props}
    />
  );
}

function DialogClose(props: React.ComponentProps<typeof BaseDialog.Close>) {
  return <BaseDialog.Close data-slot="dialog-close" {...props} />;
}

export interface ToneDialogProps {
  open: boolean;
  onClose: () => void;
  title: React.ReactNode;
  footer?: React.ReactNode;
  showClose?: boolean;
  closeLabel?: string;
  className?: string;
  children: React.ReactNode;
}

/**
 * Accessible Base UI Dialog with `.tone-glass-floating` surface, `--tone-z-modal` layering,
 * Escape dismissal, backdrop click close, and automatic focus return.
 */
export function ToneDialog({
  open,
  onClose,
  title,
  footer,
  showClose = true,
  closeLabel = '关闭',
  className,
  children,
}: ToneDialogProps) {
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogContent className={className}>
        <div className="relative flex items-center justify-between gap-2">
          <DialogTitle>{title}</DialogTitle>
          {showClose ? (
            <DialogClose
              aria-label={closeLabel}
              className="tone-focus absolute top-0 right-0 inline-flex size-7 min-h-0 cursor-pointer items-center justify-center rounded-[var(--tone-radius-sm)] border-0 bg-transparent p-0 text-[var(--tone-ink-muted)] transition-colors duration-[var(--tone-dur-micro,120ms)] hover:bg-[var(--tone-bg-hover)] hover:text-[var(--tone-ink)]"
            >
              <X className="size-4" strokeWidth={1.5} absoluteStrokeWidth aria-hidden="true" />
            </DialogClose>
          ) : null}
        </div>
        <div className="min-w-0">{children}</div>
        {footer ? <div className="flex items-center justify-end gap-2 pt-1">{footer}</div> : null}
      </DialogContent>
    </Dialog>
  );
}

export { Dialog, DialogClose, DialogContent, DialogOverlay, DialogTitle, DialogTrigger };
