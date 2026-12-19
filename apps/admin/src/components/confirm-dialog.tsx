import { Loader2 } from 'lucide-react';
import React from 'react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from './ui/alert-dialog';

/** 共用确认对话框：标题 + 说明 + 可选影响细节 + 确认按钮（pending 时锁定关闭与取消）。 */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  detail,
  actionLabel,
  pendingLabel,
  variant = 'destructive',
  pending = false,
  onAction,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  detail?: React.ReactNode;
  actionLabel: string;
  pendingLabel?: string;
  variant?: 'destructive' | 'default';
  pending?: boolean;
  onAction: () => void;
}) {
  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (pending && !next) return;
        onOpenChange(next);
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        {detail ? (
          <div className="rounded-[var(--tone-radius-md)] border border-[var(--tone-border)] bg-[var(--tone-bg-subtle)] px-3 py-2 text-[length:var(--tone-text-sm)] text-[var(--tone-ink-secondary)]">
            {detail}
          </div>
        ) : null}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>取消</AlertDialogCancel>
          <AlertDialogAction variant={variant} disabled={pending} onClick={onAction}>
            {pending ? (
              <>
                <Loader2
                  className="size-3.5 animate-spin motion-reduce:animate-none"
                  strokeWidth={1.75}
                />
                {pendingLabel ?? '处理中…'}
              </>
            ) : (
              actionLabel
            )}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
