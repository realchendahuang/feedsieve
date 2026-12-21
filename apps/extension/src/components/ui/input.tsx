import { X } from 'lucide-react';
import * as React from 'react';
import { cn } from './cn';

/** Detect CJK IME composition state to prevent Enter-to-confirm candidate selection from submitting forms. */
export function isImeComposing(event: React.KeyboardEvent<HTMLElement> | KeyboardEvent): boolean {
  const native = 'nativeEvent' in event ? event.nativeEvent : event;
  return native.isComposing || native.keyCode === 229;
}

const INPUT_HEIGHT = {
  sm: 'h-[var(--tone-control-h-sm,30px)] px-2.5',
  md: 'h-[var(--tone-control-h-md,32px)] px-3',
  lg: 'h-[var(--tone-control-h-lg,38px)] px-3.5',
} as const;

export interface ToneInputProps extends Omit<React.ComponentPropsWithRef<'input'>, 'size'> {
  size?: keyof typeof INPUT_HEIGHT;
  leadingIcon?: React.ReactNode;
  trailing?: React.ReactNode;
  clearable?: boolean;
  onClear?: () => void;
  clearLabel?: string;
  error?: string | boolean | null;
  wrapperClassName?: string;
  /** Fires on Enter only when not in CJK IME composition. */
  onEnter?: () => void;
}

/**
 * Tone UI text input with recessed `.tone-field-surface` trough, >=12px text,
 * Cobalt focus ring, and built-in CJK IME `isComposing` guard.
 */
export function ToneInput({
  size = 'md',
  leadingIcon,
  trailing,
  clearable = false,
  onClear,
  clearLabel = '清空',
  error,
  wrapperClassName,
  className,
  onKeyDown,
  onEnter,
  value,
  disabled,
  ref,
  ...props
}: ToneInputProps) {
  const innerRef = React.useRef<HTMLInputElement | null>(null);
  const invalid = Boolean(error);
  const hasValue = typeof value === 'string' ? value.length > 0 : Boolean(value);
  const showClear = clearable && hasValue && !disabled;

  const setInputRef = (node: HTMLInputElement | null) => {
    innerRef.current = node;
    if (typeof ref === 'function') {
      ref(node);
    } else if (ref && 'current' in ref) {
      ref.current = node;
    }
  };

  const handleClear = () => {
    onClear?.();
    innerRef.current?.focus();
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter' && isImeComposing(event)) {
      event.preventDefault();
      return;
    }
    if (event.key === 'Escape' && showClear && onClear) {
      event.preventDefault();
      event.stopPropagation();
      onClear();
      return;
    }
    if (event.key === 'Enter' && onEnter) {
      event.preventDefault();
      onEnter();
    }
    onKeyDown?.(event);
  };

  return (
    <div
      data-slot="input-wrapper"
      data-invalid={invalid ? 'true' : undefined}
      data-disabled={disabled ? 'true' : undefined}
      className={cn(
        'tone-field-surface relative flex w-full items-center gap-2 rounded-[var(--tone-radius-md)] border border-[var(--tone-border-control)] bg-[var(--tone-bg-input)] shadow-[var(--tone-input-trough)] transition-[border-color,box-shadow] duration-[var(--tone-dur-micro,120ms)] ease-[var(--tone-ease-out)] motion-reduce:transition-none hover:border-[var(--tone-border-hover)] focus-within:border-[var(--tone-accent)] focus-within:shadow-[var(--tone-shadow-focus)] [corner-shape:var(--tone-corner-shape)]',
        invalid && 'border-[var(--tone-danger)]',
        disabled && 'opacity-50',
        INPUT_HEIGHT[size],
        wrapperClassName,
      )}
    >
      {leadingIcon ? (
        <span className="inline-flex shrink-0 items-center text-[var(--tone-ink-faint)]">
          {leadingIcon}
        </span>
      ) : null}
      <input
        ref={setInputRef}
        data-slot="input"
        aria-invalid={invalid || undefined}
        disabled={disabled}
        value={value}
        onKeyDown={handleKeyDown}
        className={cn(
          'min-h-0 min-w-0 flex-1 rounded-none border-0 bg-transparent p-0 text-[13px] leading-normal font-normal text-[var(--tone-ink)] shadow-none placeholder:text-[var(--tone-ink-faint)] focus:shadow-none focus:outline-none focus-visible:shadow-none disabled:cursor-not-allowed',
          className,
        )}
        {...props}
      />
      {showClear ? (
        <button
          type="button"
          onClick={handleClear}
          aria-label={clearLabel}
          className="tone-focus inline-flex size-5 min-h-0 shrink-0 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent p-0 text-[var(--tone-ink-faint)] shadow-none transition-colors duration-[var(--tone-dur-micro,120ms)] hover:bg-[var(--tone-bg-hover)] hover:text-[var(--tone-ink)]"
        >
          <X
            className="size-3.5 shrink-0"
            strokeWidth={1.5}
            absoluteStrokeWidth
            aria-hidden="true"
          />
        </button>
      ) : null}
      {trailing ? (
        <span className="inline-flex shrink-0 items-center text-[var(--tone-ink-muted)]">
          {trailing}
        </span>
      ) : null}
    </div>
  );
}

export interface ToneTextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  error?: string | boolean | null;
  /** Fires on Cmd/Ctrl+Enter only when not in CJK IME composition. */
  onMetaEnter?: () => void;
}

/** Tone UI multi-line textarea with Cobalt focus ring and CJK IME `isComposing` guard. */
export function ToneTextarea({
  error,
  onMetaEnter,
  onKeyDown,
  className,
  disabled,
  ...props
}: ToneTextareaProps) {
  const invalid = Boolean(error);

  const handleKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      if (isImeComposing(event)) return;
      onMetaEnter?.();
    }
    onKeyDown?.(event);
  };

  return (
    <textarea
      data-slot="textarea"
      aria-invalid={invalid || undefined}
      disabled={disabled}
      onKeyDown={handleKeyDown}
      className={cn(
        'tone-field-surface tone-focus w-full min-w-0 resize-y rounded-[var(--tone-radius-md)] border border-[var(--tone-border-control)] bg-[var(--tone-bg-input)] px-3 py-2 text-[13px] leading-relaxed font-normal text-[var(--tone-ink)] shadow-[var(--tone-input-trough)] transition-[border-color,box-shadow] duration-[var(--tone-dur-micro,120ms)] ease-[var(--tone-ease-out)] motion-reduce:transition-none placeholder:text-[var(--tone-ink-faint)] hover:not-disabled:border-[var(--tone-border-hover)] focus-visible:border-[var(--tone-accent)] disabled:cursor-not-allowed disabled:opacity-50 [corner-shape:var(--tone-corner-shape)]',
        invalid && 'border-[var(--tone-danger)]',
        className,
      )}
      {...props}
    />
  );
}

export interface ToneFieldProps {
  label?: React.ReactNode;
  htmlFor?: string;
  error?: string | null;
  /** Optional inline help node (e.g. `<ToneHelpIcon text="..." />`), never a visible filler paragraph. */
  help?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}

export function ToneField({ label, htmlFor, error, help, className, children }: ToneFieldProps) {
  return (
    <div data-slot="field" className={cn('flex flex-col gap-1.5', className)}>
      {label ? (
        <div className="flex items-center gap-1.5">
          <label
            htmlFor={htmlFor}
            className="text-[12px] font-medium text-[var(--tone-ink-secondary)]"
          >
            {label}
          </label>
          {help}
        </div>
      ) : null}
      {children}
      {error ? (
        <div role="alert" className="text-[13px] font-normal text-[var(--tone-danger-ink)]">
          {error}
        </div>
      ) : null}
    </div>
  );
}

export { ToneField as Field, ToneInput as Input, ToneTextarea as Textarea };
