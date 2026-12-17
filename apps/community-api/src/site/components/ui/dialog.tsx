import { Dialog as BaseDialog } from '@base-ui/react/dialog';
import { X } from 'lucide-react';
import * as React from 'react';
import { cn } from './../../lib/utils';
import { ToneButton, type ToneButtonProps } from './button';

const MAX_WIDTH_CLS = {
  sm: 'max-w-sm',
  md: 'max-w-md',
  lg: 'max-w-lg',
  xl: 'max-w-xl',
  '2xl': 'max-w-2xl',
  full: 'max-w-[calc(100%-2rem)]',
} as const;

/** Tone UI v1.2 弹窗基件：@base-ui/react Dialog + `.tone-glass-floating` 浮层 */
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
      className={cn(
        'pr-8 text-[length:var(--tone-text-lg)] font-semibold tracking-[var(--tone-tracking-heading)] text-[var(--tone-ink)]',
        className,
      )}
      {...props}
    />
  );
}

function DialogDescription({
  className,
  ...props
}: React.ComponentProps<typeof BaseDialog.Description>) {
  return (
    <BaseDialog.Description
      data-slot="dialog-description"
      className={cn(
        'text-[length:var(--tone-text-sm)] leading-relaxed text-[var(--tone-ink-muted)]',
        className,
      )}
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
      className="tone-pressable tone-press-icon tone-focus absolute top-4 right-4 inline-flex min-h-0 size-8 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent p-0 text-[var(--tone-ink-secondary)] shadow-none transition-colors duration-[var(--tone-dur-micro)] hover:bg-[var(--tone-bg-hover)] hover:text-[var(--tone-ink)]"
    >
      <X className="size-4" strokeWidth={1.5} absoluteStrokeWidth aria-hidden="true" />
    </DialogClose>
  );
}

function ToneDialogHeader({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div data-slot="dialog-header" className={cn('space-y-1', className)} {...props} />;
}

function ToneDialogBody({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div data-slot="dialog-body" className={cn('min-w-0', className)} {...props} />;
}

function ToneDialogFooter({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn('flex flex-wrap items-center justify-end gap-2', className)}
      {...props}
    />
  );
}

function ToneDialogAction({ variant = 'primary', ...props }: ToneButtonProps) {
  return <ToneButton variant={variant} {...props} />;
}

export interface ToneDialogProps {
  open: boolean;
  onClose?: () => void;
  onOpenChange?: (open: boolean) => void;
  title?: React.ReactNode;
  description?: React.ReactNode;
  footer?: React.ReactNode;
  maxWidth?: keyof typeof MAX_WIDTH_CLS;
  className?: string;
  children?: React.ReactNode;
}

/** 高阶便捷封装：与 Tone UI L2 `ToneDialog` API 对齐 */
function ToneDialog({
  open,
  onClose,
  onOpenChange,
  title,
  description,
  footer,
  maxWidth = 'md',
  className,
  children,
}: ToneDialogProps) {
  const handleOpenChange = (next: boolean) => {
    onOpenChange?.(next);
    if (!next) onClose?.();
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className={cn(MAX_WIDTH_CLS[maxWidth], className)}>
        <DialogCloseX />
        {(title || description) && (
          <ToneDialogHeader>
            {title && <DialogTitle>{title}</DialogTitle>}
            {description && <DialogDescription>{description}</DialogDescription>}
          </ToneDialogHeader>
        )}
        {children && <ToneDialogBody>{children}</ToneDialogBody>}
        {footer && <ToneDialogFooter>{footer}</ToneDialogFooter>}
      </DialogContent>
    </Dialog>
  );
}

export {
  Dialog,
  DialogTrigger,
  DialogOverlay,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogClose,
  DialogCloseX,
  ToneDialog,
  ToneDialogHeader,
  ToneDialogBody,
  ToneDialogFooter,
  ToneDialogAction,
};
