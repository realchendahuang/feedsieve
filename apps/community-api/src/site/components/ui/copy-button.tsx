import { Check, Copy } from 'lucide-react';
import * as React from 'react';
import { cn } from './../../lib/utils';
import { ToneButton, type ToneButtonProps } from './button';
import { toast } from './toast';

export interface ToneCopyButtonProps
  extends Omit<ToneButtonProps, 'onClick' | 'children' | 'value'> {
  /** 要复制的文本，支持静态字符串或按需计算函数 */
  value: string | (() => string);
  /** 按钮文案（省略时为纯图标按钮） */
  label?: string;
  copiedLabel?: string;
  /** 可选触发全局 Toast 提示（默认仅图标切换 + sr-only 播报） */
  toastMessage?: string;
  onCopied?: (text: string) => void;
  onCopyError?: () => void;
  resetDelayMs?: number;
}

/**
 * 剪贴板复制按钮（对齐 `/zh/ai`）：
 * - `Copy` -> `Check`（1.5px 光学线宽）图标即时切换 + `sr-only` live region 无障碍播报
 * - Router-free，可在 SSR 组件测试中独立渲染
 */
export function ToneCopyButton({
  value,
  label,
  copiedLabel = '已复制',
  toastMessage,
  onCopied,
  onCopyError,
  resetDelayMs = 1800,
  variant = 'secondary',
  size,
  className,
  'aria-label': ariaLabel,
  disabled,
  ...props
}: ToneCopyButtonProps) {
  const [copied, setCopied] = React.useState(false);
  const timerRef = React.useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  React.useEffect(() => {
    return () => clearTimeout(timerRef.current);
  }, []);

  const writeToClipboard = async (text: string): Promise<boolean> => {
    if (navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch {
        /* 权限或非安全上下文降级到 execCommand */
      }
    }
    if (typeof document === 'undefined') return false;
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    textarea.style.pointerEvents = 'none';
    document.body.appendChild(textarea);
    try {
      textarea.select();
      return document.execCommand('copy');
    } catch {
      return false;
    } finally {
      document.body.removeChild(textarea);
    }
  };

  const handleClick = async () => {
    const text = typeof value === 'function' ? value() : value;
    if (!text) return;
    const ok = await writeToClipboard(text);
    if (ok) {
      setCopied(true);
      clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => setCopied(false), resetDelayMs);
      if (toastMessage) toast.success(toastMessage);
      onCopied?.(text);
    } else if (onCopyError) {
      onCopyError();
    } else {
      toast.info('复制失败，请手动复制');
    }
  };

  const resolvedSize = size ?? (label ? 'sm' : 'icon-sm');

  return (
    <>
      <ToneButton
        variant={variant}
        size={resolvedSize}
        disabled={disabled}
        onClick={handleClick}
        aria-label={ariaLabel ?? (copied ? copiedLabel : (label ?? '复制'))}
        className={cn(className)}
        {...props}
      >
        {copied ? (
          <Check
            className="tone-check-pop size-3.5 text-[var(--tone-success-ink)]"
            strokeWidth={1.5}
            absoluteStrokeWidth
            aria-hidden="true"
          />
        ) : (
          <Copy className="size-3.5" strokeWidth={1.5} absoluteStrokeWidth aria-hidden="true" />
        )}
        {label && (
          <span className="inline-grid place-items-center">
            <span aria-hidden="true" className="invisible col-start-1 row-start-1">
              {label.length >= copiedLabel.length ? label : copiedLabel}
            </span>
            <span className="col-start-1 row-start-1">{copied ? copiedLabel : label}</span>
          </span>
        )}
      </ToneButton>
      <span className="sr-only" role="status" aria-live="polite">
        {copied ? copiedLabel : ''}
      </span>
    </>
  );
}

export { ToneCopyButton as CopyButton };
