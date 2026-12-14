import { Dialog as BaseDialog } from '@base-ui/react/dialog';
import { X } from 'lucide-react';
import * as React from 'react';
import { cn } from './../../lib/utils';

/** Tone UI v12.0 弹窗基件：@base-ui/react Dialog + Pure CSS Floating Glass 浮层 */
function Dialog(props: React.ComponentProps<typeof BaseDialog.Root>) {
  return <BaseDialog.Root data-slot="dialog" {...props} />;
}

function DialogTrigger(props: React.ComponentProps<typeof BaseDialog.Trigger>) {
  return <BaseDialog.Trigger data-slot="dialog-trigger" {...props} />;
}

function DialogOverlay({
  className,
  ...props
}: React.ComponentProps<typeof BaseDialog.Backdrop>) {
  return (
    <BaseDialog.Backdrop
      data-slot="dialog-overlay"
      className={cn(
        'tone-scrim-motion fixed inset-0 bg-[var(--tone-scrim)] backdrop-blur-[4px]',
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
          'tone-glass-floating tone-popup-motion tone-scrollbar tone-focus fixed top-20 left-1/2 grid max-h-[85dvh] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 gap-5 overflow-y-auto rounded-[var(--tone-radius-xl)] border p-5 text-[var(--tone-ink)] [corner-shape:var(--tone-corner-shape)] sm:top-1/2 sm:-translate-y-1/2 sm:p-6',
          className,
        )}
        style={{
          zIndex: 'var(--tone-z-modal)',
          ...style,
        }}
        {...props}
      />
    </BaseDialog.Portal>
  );
}

function DialogTitle({ className, ...props }: React.ComponentProps<typeof BaseDialog.Title>) {
  return (
    <BaseDialog.Title
      data-slot="dialog-title"
      className={cn('text-xl font-semibold text-[var(--tone-ink)]', className)}
      {...props}
    />
  );
}

function DialogClose(props: React.ComponentProps<typeof BaseDialog.Close>) {
  return <BaseDialog.Close data-slot="dialog-close" {...props} />;
}

/** 内容右上角关闭按钮（配合 DialogClose 使用） */
function DialogCloseX() {
  return (
    <DialogClose
      aria-label="关闭"
      className="tone-pressable tone-press-icon tone-focus absolute top-4 right-4 inline-flex min-h-0 size-8 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent p-0 text-[var(--tone-ink-secondary)] shadow-none hover:bg-[var(--tone-bg-hover)] hover:text-[var(--tone-ink)]"
    >
      <X className="size-4" strokeWidth={1.5} absoluteStrokeWidth />
    </DialogClose>
  );
}

export {
  Dialog,
  DialogTrigger,
  DialogOverlay,
  DialogContent,
  DialogTitle,
  DialogClose,
  DialogCloseX,
};
