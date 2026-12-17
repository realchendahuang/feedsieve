import { AlertCircle, ChevronDown, X } from 'lucide-react';
import * as React from 'react';
import { cn } from './../../lib/utils';

/** 识别中文/日文/韩文输入法合成态，防止回车选词误触发表单提交 */
export function isImeComposing(
  event: React.KeyboardEvent<HTMLElement> | KeyboardEvent,
): boolean {
  const native = 'nativeEvent' in event ? event.nativeEvent : event;
  return Boolean(native.isComposing || (native as KeyboardEvent).keyCode === 229);
}

const INPUT_HEIGHT = {
  sm: 'h-[var(--tone-control-h-sm)]',
  md: 'h-[var(--tone-control-h-md)]',
  lg: 'h-[var(--tone-control-h-lg)]',
} as const;

export interface ToneInputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'size'> {
  size?: keyof typeof INPUT_HEIGHT;
  leadingIcon?: React.ReactNode;
  startAdornment?: React.ReactNode;
  trailing?: React.ReactNode;
  endAdornment?: React.ReactNode;
  clearable?: boolean;
  onClear?: () => void;
  error?: string | boolean | null;
  wrapperClassName?: string;
  /** 非 IME 合成态下按 Enter 触发 */
  onEnter?: () => void;
}

/**
 * Tone UI v1.2 输入框：
 * - `.tone-field-surface` 统一不透明凹槽表面 + `--tone-border-control`
 * - `text-[16px] sm:text-[14px]` 移动端 16px 防 iOS 自动缩放
 * - 内置 CJK IME `isComposing` 守卫
 */
export function ToneInput({
  size = 'md',
  leadingIcon,
  startAdornment,
  trailing,
  endAdornment,
  clearable = false,
  onClear,
  error,
  wrapperClassName,
  className,
  onKeyDown,
  onEnter,
  value,
  disabled,
  ...props
}: ToneInputProps) {
  const invalid = Boolean(error);
  const start = leadingIcon ?? startAdornment;
  const end = trailing ?? endAdornment;
  const hasValue = typeof value === 'string' ? value.length > 0 : Boolean(value);
  const showClear = clearable && hasValue && !disabled;

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter' && isImeComposing(event)) {
      return;
    }
    if (event.key === 'Enter' && onEnter) {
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
        'tone-field-surface relative flex w-full items-center gap-2 px-[var(--tone-input-px-md)]',
        INPUT_HEIGHT[size],
        size === 'sm' && 'px-[var(--tone-input-px-sm)]',
        wrapperClassName,
      )}
    >
      {start && (
        <span className="inline-flex shrink-0 items-center text-[var(--tone-ink-faint)]">
          {start}
        </span>
      )}
      <input
        data-slot="input"
        aria-invalid={invalid || undefined}
        disabled={disabled}
        value={value}
        onKeyDown={handleKeyDown}
        className={cn(
          'min-h-0 min-w-0 flex-1 rounded-none border-0 bg-transparent p-0 text-[16px] leading-normal font-normal text-[var(--tone-ink)] shadow-none placeholder:text-[var(--tone-ink-faint)] focus:shadow-none focus:outline-none focus-visible:shadow-none disabled:cursor-not-allowed sm:text-[14px] dark:placeholder:text-[var(--tone-ink-muted)]',
          className,
        )}
        {...props}
      />
      {showClear && (
        <button
          type="button"
          onClick={onClear}
          aria-label="清空"
          className="tone-focus inline-flex min-h-0 size-5 shrink-0 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent p-0 text-[var(--tone-ink-faint)] shadow-none transition-colors duration-[var(--tone-dur-micro)] hover:bg-[var(--tone-bg-hover)] hover:text-[var(--tone-ink)]"
        >
          <X className="size-3.5 shrink-0" strokeWidth={1.5} absoluteStrokeWidth aria-hidden="true" />
        </button>
      )}
      {end && (
        <span className="inline-flex shrink-0 items-center text-[var(--tone-ink-muted)]">{end}</span>
      )}
    </div>
  );
}

export interface ToneTextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  error?: string | boolean | null;
  /** 非 IME 合成态下按 Cmd/Ctrl + Enter 触发 */
  onSubmitShortcut?: () => void;
}

export function ToneTextarea({
  error,
  className,
  onKeyDown,
  onSubmitShortcut,
  ...props
}: ToneTextareaProps) {
  const invalid = Boolean(error);

  const handleKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && isImeComposing(event)) {
      return;
    }
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey) && onSubmitShortcut) {
      event.preventDefault();
      onSubmitShortcut();
      return;
    }
    onKeyDown?.(event);
  };

  return (
    <textarea
      data-slot="textarea"
      aria-invalid={invalid || undefined}
      onKeyDown={handleKeyDown}
      className={cn(
        'tone-field-surface block min-h-[104px] w-full resize-y px-[var(--tone-input-px-md)] py-2.5 text-[16px] leading-relaxed font-normal text-[var(--tone-ink)] placeholder:text-[var(--tone-ink-faint)] sm:text-[14px] dark:placeholder:text-[var(--tone-ink-muted)]',
        className,
      )}
      {...props}
    />
  );
}

export interface ToneSelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface ToneSelectProps
  extends Omit<React.SelectHTMLAttributes<HTMLSelectElement>, 'size'> {
  size?: keyof typeof INPUT_HEIGHT;
  options?: ReadonlyArray<ToneSelectOption>;
  error?: string | boolean | null;
  wrapperClassName?: string;
}

export function ToneSelect({
  size = 'md',
  options,
  error,
  wrapperClassName,
  className,
  children,
  disabled,
  ...props
}: ToneSelectProps) {
  const invalid = Boolean(error);
  return (
    <div
      data-slot="select-wrapper"
      data-invalid={invalid ? 'true' : undefined}
      data-disabled={disabled ? 'true' : undefined}
      className={cn('relative inline-flex w-full items-center', wrapperClassName)}
    >
      <select
        data-slot="select"
        aria-invalid={invalid || undefined}
        disabled={disabled}
        className={cn(
          'tone-field-surface w-full appearance-none pr-9 pl-[var(--tone-input-px-md)] text-[16px] font-normal text-[var(--tone-ink)] sm:text-[14px]',
          INPUT_HEIGHT[size],
          size === 'sm' && 'pl-[var(--tone-input-px-sm)]',
          className,
        )}
        {...props}
      >
        {options
          ? options.map((opt) => (
              <option key={opt.value} value={opt.value} disabled={opt.disabled}>
                {opt.label}
              </option>
            ))
          : children}
      </select>
      <ChevronDown
        className="pointer-events-none absolute right-3 size-4 text-[var(--tone-ink-muted)]"
        strokeWidth={1.5}
        absoluteStrokeWidth
        aria-hidden="true"
      />
    </div>
  );
}

export interface ToneFieldProps extends React.HTMLAttributes<HTMLDivElement> {
  htmlFor?: string;
  label?: React.ReactNode;
  required?: boolean;
  hint?: React.ReactNode;
  description?: React.ReactNode;
  error?: React.ReactNode;
}

export function ToneFieldLabel({
  htmlFor,
  required,
  className,
  children,
  ...props
}: React.LabelHTMLAttributes<HTMLLabelElement> & { required?: boolean }) {
  return (
    <label
      htmlFor={htmlFor}
      data-slot="field-label"
      className={cn(
        'text-[length:var(--tone-text-sm)] font-medium text-[var(--tone-ink-secondary)]',
        className,
      )}
      {...props}
    >
      {children}
      {required && (
        <span aria-hidden="true" className="ml-0.5 text-[var(--tone-danger-ink)]">
          *
        </span>
      )}
    </label>
  );
}

export function ToneFieldDescription({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      data-slot="field-description"
      className={cn('text-[length:var(--tone-text-sm)] text-[var(--tone-ink-muted)]', className)}
      {...props}
    />
  );
}

export function ToneFieldError({
  className,
  children,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  if (!children) return null;
  return (
    <div
      role="alert"
      data-slot="field-error"
      className={cn(
        'inline-flex items-center gap-1.5 text-[length:var(--tone-text-sm)] font-medium text-[var(--tone-danger-ink)]',
        className,
      )}
      {...props}
    >
      <AlertCircle className="size-3.5 shrink-0" strokeWidth={1.5} absoluteStrokeWidth aria-hidden="true" />
      <span>{children}</span>
    </div>
  );
}

export function ToneField({
  htmlFor,
  label,
  required,
  hint,
  description,
  error,
  className,
  children,
  ...props
}: ToneFieldProps) {
  return (
    <div data-slot="field" className={cn('space-y-1.5', className)} {...props}>
      {(label || hint) && (
        <div className="flex items-baseline justify-between gap-2">
          {label ? (
            <ToneFieldLabel htmlFor={htmlFor} required={required}>
              {label}
            </ToneFieldLabel>
          ) : (
            <span />
          )}
          {hint && (
            <span className="tone-tabular text-[length:var(--tone-text-xs)] text-[var(--tone-ink-muted)]">
              {hint}
            </span>
          )}
        </div>
      )}
      {children}
      {error ? (
        <ToneFieldError>{error}</ToneFieldError>
      ) : description ? (
        <ToneFieldDescription>{description}</ToneFieldDescription>
      ) : null}
    </div>
  );
}

export {
  ToneInput as Input,
  ToneTextarea as Textarea,
  ToneSelect as Select,
  ToneField as Field,
};
