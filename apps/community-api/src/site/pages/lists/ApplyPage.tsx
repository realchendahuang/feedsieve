import { Link, useLocation } from '@tanstack/react-router';
import { ArrowLeft, Check, CheckCircle2, RefreshCw } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { ToneStatusIcon } from '../../components/ui/badge';
import { ToneButton } from '../../components/ui/button';
import { ToneCard } from '../../components/ui/card';
import { ToneField, ToneInput, ToneTextarea } from '../../components/ui/input';
import { cn } from './../../lib/utils';
import { ERROR_TEXT, errorText } from './KeywordsPanel';

const HANDLE_RE = /^[A-Za-z0-9_]{1,15}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const RESEND_COOLDOWN_SEC = 60;

/**
 * 从用户粘贴的 `@handle` 或 X/Twitter 主页链接中自动提取纯 handle。
 * 无法识别为 URL 时仅去首尾空白与前缀 `@`。
 */
export function extractHandleInput(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const urlMatch = trimmed.match(
    /^(?:https?:\/\/)?(?:www\.|mobile\.)?(?:x\.com|twitter\.com)\/([A-Za-z0-9_]{1,15})(?:[/?#].*)?$/i,
  );
  if (urlMatch?.[1]) return urlMatch[1];
  return trimmed.replace(/^@+/, '');
}

/** 清洗验证码输入：去除空格与非数字，仅保留前 6 位 */
export function sanitizeOtpCode(raw: string): string {
  return raw.replace(/\D/g, '').slice(0, 6);
}

export interface ApplyFieldErrors {
  handle?: string;
  email?: string;
  statement?: string;
}

export function validateApplyForm(input: {
  handle: string;
  email: string;
  statement: string;
}): ApplyFieldErrors {
  const errors: ApplyFieldErrors = {};
  const cleanHandle = extractHandleInput(input.handle);
  if (!HANDLE_RE.test(cleanHandle)) {
    errors.handle = ERROR_TEXT.invalid_handle;
  }
  const cleanEmail = input.email.trim();
  if (!cleanEmail || cleanEmail.length > 254 || !EMAIL_RE.test(cleanEmail)) {
    errors.email = ERROR_TEXT.invalid_email;
  }
  const stmtLen = input.statement.trim().length;
  if (stmtLen < 8 || stmtLen > 500) {
    errors.statement = ERROR_TEXT.invalid_statement;
  }
  return errors;
}

/**
 * 入册申请与误标申诉页：
 * 两步提交 + 完成确认：1 填写信息（@handle + 邮箱 + 说明）→ 2 邮箱验证（6 位验证码 + 原地重发）→ 3 已受理。
 * POST /v1/applications 与 /verify 同源不变；限流（20 条/IP/日）在服务端。
 */
export default function ApplyPage() {
  const searchStr = useLocation({ select: (loc) => loc.searchStr });
  const [phase, setPhase] = useState<'form' | 'verify' | 'done'>('form');
  const [kind, setKind] = useState<'whitelist' | 'appeal'>(() => {
    const params = new URLSearchParams(searchStr);
    return params.get('kind') === 'appeal' ? 'appeal' : 'whitelist';
  });
  const [handle, setHandle] = useState(() => {
    const params = new URLSearchParams(searchStr);
    return extractHandleInput(params.get('handle') ?? '').slice(0, 15);
  });
  const [email, setEmail] = useState('');
  const [statement, setStatement] = useState('');
  const [code, setCode] = useState('');
  const [fieldErrors, setFieldErrors] = useState<ApplyFieldErrors>({});
  const [codeError, setCodeError] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ text: string; tone: 'info' | 'success' | 'error' } | null>(null);
  const [busy, setBusy] = useState(false);
  const [resending, setResending] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [submittedInfo, setSubmittedInfo] = useState<{
    handle: string;
    kind: 'whitelist' | 'appeal';
  } | null>(null);

  const codeInputRef = useRef<HTMLInputElement>(null);
  const [syncedSearch, setSyncedSearch] = useState(searchStr);

  // 同页带不同 ?kind=&handle= 导航过来时同步预填（render 阶段派生重置，避免 useEffect 级联渲染）
  if (searchStr !== syncedSearch) {
    setSyncedSearch(searchStr);
    if (phase !== 'verify') {
      const params = new URLSearchParams(searchStr);
      const nextKind = params.get('kind');
      const nextHandle = params.get('handle');
      if (nextKind === 'appeal' || nextKind === 'whitelist') setKind(nextKind);
      if (nextHandle) setHandle(extractHandleInput(nextHandle).slice(0, 15));
      if (phase === 'done') setPhase('form');
    }
  }

  // 进入验证阶段自动聚焦验证码输入框
  useEffect(() => {
    if (phase === 'verify') {
      codeInputRef.current?.focus();
    }
  }, [phase]);

  // 重发验证码冷却倒计时
  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = setInterval(() => {
      setResendCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [resendCooldown]);

  const trimmedStatementLen = statement.trim().length;
  const statementTooShort = trimmedStatementLen > 0 && trimmedStatementLen < 8;
  const cleanHandle = extractHandleInput(handle);

  const requestVerificationCode = async (isResend: boolean) => {
    const normalizedHandle = extractHandleInput(handle);
    const normalizedEmail = email.trim();
    const normalizedStatement = statement.trim();

    if (!isResend) {
      const errors = validateApplyForm({
        handle: normalizedHandle,
        email: normalizedEmail,
        statement: normalizedStatement,
      });
      setFieldErrors(errors);
      if (Object.keys(errors).length > 0) {
        setMsg(null);
        return;
      }
      if (normalizedHandle !== handle) setHandle(normalizedHandle);
      if (normalizedEmail !== email) setEmail(normalizedEmail);
    }

    if (isResend) setResending(true);
    else setBusy(true);
    setMsg({ text: isResend ? '重新发送验证码…' : '提交中…', tone: 'info' });
    try {
      const res = await fetch('/v1/applications', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          handle: normalizedHandle,
          email: normalizedEmail,
          kind,
          statement: normalizedStatement,
        }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string; dev_code?: string };
      if (!res.ok) throw new Error(body.error ?? 'network');
      if (body.dev_code) setCode(sanitizeOtpCode(body.dev_code));
      setPhase('verify');
      setCodeError(null);
      setResendCooldown(RESEND_COOLDOWN_SEC);
      setMsg({
        text: isResend
          ? `新验证码已发送至 ${normalizedEmail}（10 分钟内有效）`
          : `验证码已发送至 ${normalizedEmail}（10 分钟内有效）`,
        tone: 'info',
      });
    } catch (error) {
      const codeKey = error instanceof Error ? error.message : 'network';
      const text = errorText(codeKey);
      if (!isResend) {
        if (codeKey === 'invalid_handle') setFieldErrors((prev) => ({ ...prev, handle: text }));
        else if (codeKey === 'invalid_email') setFieldErrors((prev) => ({ ...prev, email: text }));
        else if (codeKey === 'invalid_statement')
          setFieldErrors((prev) => ({ ...prev, statement: text }));
      }
      setMsg({ text, tone: 'error' });
    } finally {
      if (isResend) setResending(false);
      else setBusy(false);
    }
  };

  const submitApplication = (event?: React.FormEvent) => {
    event?.preventDefault();
    if (busy) return;
    void requestVerificationCode(false);
  };

  const submitVerify = async (event: React.FormEvent) => {
    event.preventDefault();
    const cleanedCode = sanitizeOtpCode(code);
    if (cleanedCode.length !== 6) {
      setCodeError(ERROR_TEXT.invalid_code);
      return;
    }
    setCodeError(null);
    setBusy(true);
    setMsg({ text: '验证中…', tone: 'info' });
    try {
      const res = await fetch('/v1/applications/verify', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: email.trim(), code: cleanedCode }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        error?: string;
        handle?: string;
        kind?: string;
      };
      if (!res.ok) throw new Error(body.error ?? 'network');
      setSubmittedInfo({
        handle: body.handle ?? cleanHandle,
        kind: body.kind === 'appeal' ? 'appeal' : kind,
      });
      setPhase('done');
      setMsg(null);
      setStatement('');
      setCode('');
      setResendCooldown(0);
    } catch (error) {
      const codeKey = error instanceof Error ? error.message : 'network';
      setMsg({ text: errorText(codeKey), tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const resetForNew = () => {
    setPhase('form');
    setHandle('');
    setStatement('');
    setCode('');
    setFieldErrors({});
    setCodeError(null);
    setMsg(null);
    setSubmittedInfo(null);
  };

  return (
    <div className="mx-auto max-w-[680px] px-[var(--tone-page-px)] pt-10 pb-16">
      <div className="border-b border-[var(--tone-border-subtle)] pb-5">
        <h1 className="tone-display-heading text-[24px] text-[var(--tone-ink)] sm:text-[28px]">
          申请与申诉
        </h1>
        <StepIndicator phase={phase} />
      </div>

      <div className="mt-7">
        {phase === 'form' ? (
          <form
            onSubmit={submitApplication}
            id="apply-form"
            className="tab-in space-y-5"
            noValidate
          >
            <div className="space-y-2">
              <div className="text-[length:var(--tone-text-sm)] font-medium text-[var(--tone-ink-secondary)]">
                申请类型
              </div>
              <div className="grid gap-2.5 sm:grid-cols-2" role="radiogroup" aria-label="申请类型">
                <KindCard
                  value="whitelist"
                  checked={kind === 'whitelist'}
                  onChange={() => setKind('whitelist')}
                  title="推荐白名单"
                  desc="入册说明，公示展示"
                />
                <KindCard
                  value="appeal"
                  checked={kind === 'appeal'}
                  onChange={() => setKind('appeal')}
                  title="误标申诉"
                  desc="公示条目有误，请复核"
                />
              </div>
            </div>

            <ToneField htmlFor="apply-handle" label="X 账号" required error={fieldErrors.handle}>
              <ToneInput
                id="apply-handle"
                type="text"
                value={handle}
                error={fieldErrors.handle}
                onChange={(e) => {
                  setHandle(e.target.value);
                  if (fieldErrors.handle)
                    setFieldErrors((prev) => ({ ...prev, handle: undefined }));
                }}
                onBlur={() => {
                  const extracted = extractHandleInput(handle);
                  if (extracted !== handle) setHandle(extracted);
                }}
                clearable
                onClear={() => {
                  setHandle('');
                  setFieldErrors((prev) => ({ ...prev, handle: undefined }));
                }}
                placeholder="@账号 或粘贴 x.com 主页链接"
                maxLength={120}
                autoComplete="off"
                aria-label="账号名"
              />
            </ToneField>

            <ToneField htmlFor="apply-email" label="验证邮箱" required error={fieldErrors.email}>
              <ToneInput
                id="apply-email"
                type="email"
                value={email}
                error={fieldErrors.email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (fieldErrors.email) setFieldErrors((prev) => ({ ...prev, email: undefined }));
                }}
                placeholder="name@example.com"
                autoComplete="email"
                aria-label="邮箱"
              />
            </ToneField>

            <ToneField
              htmlFor="apply-statement"
              label={kind === 'appeal' ? '申诉理由' : '入册说明'}
              required
              error={fieldErrors.statement}
              hint={
                <span
                  className={cn(
                    'tone-tabular whitespace-nowrap',
                    statementTooShort || trimmedStatementLen > 500
                      ? 'text-[var(--tone-warning-ink)]'
                      : 'text-[var(--tone-ink-muted)]',
                  )}
                >
                  {trimmedStatementLen} / 500 · 8–500 字
                </span>
              }
            >
              <ToneTextarea
                id="apply-statement"
                value={statement}
                error={fieldErrors.statement}
                onChange={(e) => {
                  setStatement(e.target.value);
                  if (fieldErrors.statement) {
                    setFieldErrors((prev) => ({ ...prev, statement: undefined }));
                  }
                }}
                onSubmitShortcut={() => submitApplication()}
                rows={4}
                maxLength={500}
                placeholder={
                  kind === 'appeal'
                    ? '说明误标情况、相关推文或补充证据'
                    : '填写账号简介、内容方向或推荐理由'
                }
                aria-label={kind === 'appeal' ? '申诉理由' : '入册说明'}
              />
            </ToneField>

            <ToneButton type="submit" variant="primary" size="lg" loading={busy} className="w-full">
              发送验证码
            </ToneButton>

            {msg && <StatusMessage id="apply-msg" text={msg.text} tone={msg.tone} />}
          </form>
        ) : phase === 'verify' ? (
          <form onSubmit={submitVerify} id="verify-form" className="tab-in space-y-5" noValidate>
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--tone-radius-md)] bg-[var(--tone-bg-subtle)] px-4 py-3 [corner-shape:var(--tone-corner-shape)]">
              <div className="min-w-0 text-[length:var(--tone-text-sm)] text-[var(--tone-ink-secondary)]">
                {cleanHandle ? (
                  <span className="font-medium text-[var(--tone-ink)]">@{cleanHandle}</span>
                ) : null}
                {cleanHandle && email ? (
                  <span aria-hidden="true" className="mx-2 text-[var(--tone-border-strong)]">
                    ·
                  </span>
                ) : null}
                {email ? <span className="break-all">{email}</span> : null}
              </div>
              <ToneButton
                type="button"
                variant="ghost"
                size="sm"
                disabled={busy || resending}
                onClick={() => {
                  setPhase('form');
                  setMsg(null);
                  setCodeError(null);
                }}
              >
                <ArrowLeft
                  className="size-3.5"
                  strokeWidth={1.5}
                  absoluteStrokeWidth
                  aria-hidden="true"
                />
                返回修改
              </ToneButton>
            </div>

            <ToneField htmlFor="verify-code" label="6 位邮箱验证码" required error={codeError}>
              <div className="flex gap-2">
                <ToneInput
                  ref={codeInputRef}
                  id="verify-code"
                  type="text"
                  value={code}
                  error={codeError}
                  onChange={(e) => {
                    setCode(sanitizeOtpCode(e.target.value));
                    if (codeError) setCodeError(null);
                  }}
                  placeholder="6 位数字验证码"
                  inputMode="numeric"
                  maxLength={6}
                  autoComplete="one-time-code"
                  aria-label="6 位验证码"
                  wrapperClassName="min-w-0 flex-1"
                  className="tone-tabular font-mono tracking-widest"
                />
                <ToneButton
                  type="submit"
                  variant="primary"
                  size="md"
                  loading={busy}
                  disabled={resending}
                >
                  验证
                </ToneButton>
              </div>
            </ToneField>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <ToneButton
                type="button"
                variant="ghost"
                size="sm"
                loading={resending}
                disabled={busy || resendCooldown > 0}
                onClick={() => void requestVerificationCode(true)}
              >
                <RefreshCw
                  className="size-3.5"
                  strokeWidth={1.5}
                  absoluteStrokeWidth
                  aria-hidden="true"
                />
                {resendCooldown > 0 ? `重新发送（${resendCooldown}s）` : '重新发送验证码'}
              </ToneButton>
            </div>

            {msg && <StatusMessage id="verify-msg" text={msg.text} tone={msg.tone} />}
          </form>
        ) : (
          <ToneCard variant="default" radius="lg" className="tab-in p-6 sm:p-8">
            <div className="flex items-start gap-3.5">
              <CheckCircle2
                className="tone-check-pop mt-0.5 size-5 shrink-0 text-[var(--tone-success-ink)]"
                strokeWidth={1.5}
                absoluteStrokeWidth
                aria-hidden="true"
              />
              <div className="min-w-0 flex-1">
                <h2 className="text-[18px] font-semibold tracking-[var(--tone-tracking-heading)] text-[var(--tone-ink)]">
                  已进入人工复核队列
                </h2>
                <p className="mt-2 text-[length:var(--tone-text-sm)] leading-relaxed text-[var(--tone-ink-secondary)]">
                  {submittedInfo?.kind === 'appeal' ? '误标申诉' : '推荐白名单申请'}（
                  <span className="font-medium text-[var(--tone-ink)]">
                    @{submittedInfo?.handle || cleanHandle}
                  </span>
                  ）已完成邮箱验证，维护者复核后将随快照更新生效。
                </p>
                <div className="mt-5 flex flex-wrap items-center gap-2.5">
                  <ToneButton variant="primary" size="sm" render={<Link to="/lists/blacklist" />}>
                    返回名单公示
                  </ToneButton>
                  <ToneButton variant="secondary" size="sm" onClick={resetForNew}>
                    继续提交其他申请
                  </ToneButton>
                </div>
              </div>
            </div>
          </ToneCard>
        )}
      </div>
    </div>
  );
}

function StepIndicator({ phase }: { phase: 'form' | 'verify' | 'done' }) {
  const step1Done = phase === 'verify' || phase === 'done';
  const step2Active = phase === 'verify';
  const step2Done = phase === 'done';

  return (
    <ol aria-label="申请步骤" className="mt-4 flex items-center gap-2.5">
      <li className="flex items-center gap-2">
        <span
          className={cn(
            'tone-tabular inline-flex size-6 shrink-0 items-center justify-center rounded-full border text-[length:var(--tone-text-xs)] font-medium',
            step1Done
              ? 'border-[var(--tone-border)] bg-[var(--tone-bg-subtle)] text-[var(--tone-ink)]'
              : 'border-transparent bg-[var(--tone-primary)] text-[var(--tone-ink-on-primary)]',
          )}
        >
          {step1Done ? (
            <Check className="size-3.5" strokeWidth={1.5} absoluteStrokeWidth aria-hidden="true" />
          ) : (
            '1'
          )}
        </span>
        <span
          className={cn(
            'text-[length:var(--tone-text-sm)] whitespace-nowrap',
            step1Done
              ? 'font-normal text-[var(--tone-ink-muted)]'
              : 'font-medium text-[var(--tone-ink)]',
          )}
        >
          填写信息
        </span>
      </li>
      <li aria-hidden="true" className="h-px w-8 bg-[var(--tone-border)]" />
      <li className="flex items-center gap-2">
        <span
          className={cn(
            'tone-tabular inline-flex size-6 shrink-0 items-center justify-center rounded-full border text-[length:var(--tone-text-xs)] font-medium',
            step2Active
              ? 'border-transparent bg-[var(--tone-primary)] text-[var(--tone-ink-on-primary)]'
              : step2Done
                ? 'border-[var(--tone-border)] bg-[var(--tone-bg-subtle)] text-[var(--tone-ink)]'
                : 'border-[var(--tone-border)] bg-transparent text-[var(--tone-ink-muted)]',
          )}
        >
          {step2Done ? (
            <Check className="size-3.5" strokeWidth={1.5} absoluteStrokeWidth aria-hidden="true" />
          ) : (
            '2'
          )}
        </span>
        <span
          className={cn(
            'text-[length:var(--tone-text-sm)] whitespace-nowrap',
            step2Active
              ? 'font-medium text-[var(--tone-ink)]'
              : 'font-normal text-[var(--tone-ink-muted)]',
          )}
        >
          邮箱验证
        </span>
      </li>
    </ol>
  );
}

function StatusMessage({
  id,
  text,
  tone,
}: {
  id: string;
  text: string;
  tone: 'info' | 'success' | 'error';
}) {
  return (
    <div
      id={id}
      role={tone === 'error' ? 'alert' : 'status'}
      className={cn(
        'flex items-center gap-2 text-[length:var(--tone-text-sm)] font-medium',
        tone === 'error' && 'text-[var(--tone-danger-ink)]',
        tone === 'success' && 'text-[var(--tone-success-ink)]',
        tone === 'info' && 'text-[var(--tone-ink-muted)]',
      )}
    >
      <ToneStatusIcon tone={tone} size="sm" />
      <span>{text}</span>
    </div>
  );
}

function KindCard({
  value,
  checked,
  onChange,
  title,
  desc,
}: {
  value: string;
  checked: boolean;
  onChange: () => void;
  title: string;
  desc: string;
}) {
  return (
    <label
      data-value={value}
      className={cn(
        'relative block cursor-pointer rounded-[var(--tone-radius-md)] border p-4 transition-[border-color,background-color,box-shadow] duration-[var(--tone-dur-micro)] [corner-shape:var(--tone-corner-shape)] focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[var(--tone-ring)]',
        checked
          ? 'border-[var(--tone-ink)] bg-[var(--tone-bg-surface)] shadow-[var(--tone-shadow-xs)]'
          : 'border-[var(--tone-border)] bg-[var(--tone-bg-surface)] hover:border-[var(--tone-border-control)] hover:bg-[var(--tone-bg-hover)]',
      )}
    >
      <input
        type="radio"
        name="kind"
        value={value}
        checked={checked}
        onChange={onChange}
        className="sr-only min-h-0"
      />
      <span className="flex items-center justify-between gap-2">
        <span className="text-[length:var(--tone-text-caption)] font-medium text-[var(--tone-ink)]">
          {title}
        </span>
        {checked && (
          <Check
            className="size-4 shrink-0 text-[var(--tone-ink)]"
            strokeWidth={1.5}
            absoluteStrokeWidth
            aria-hidden="true"
          />
        )}
      </span>
      <span className="mt-1 block text-[length:var(--tone-text-xs)] text-[var(--tone-ink-muted)]">
        {desc}
      </span>
    </label>
  );
}

export { ERROR_TEXT };
