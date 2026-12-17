import { useLocation } from '@tanstack/react-router';
import { ArrowLeft, Check } from 'lucide-react';
import { useState } from 'react';
import { ToneStatusIcon } from '../../components/ui/badge';
import { ToneButton } from '../../components/ui/button';
import { ToneField, ToneInput, ToneTextarea } from '../../components/ui/input';
import { cn } from './../../lib/utils';
import { ERROR_TEXT, errorText } from './KeywordsPanel';

/**
 * 入册申请与误伤申诉页：
 * 两步流程 = 1 填写信息（@handle + 邮箱 + 宣言）→ 2 邮箱验证（6 位验证码）。
 * POST /v1/applications 与 /verify 同源不变；限流（20 条/IP/日）在服务端。
 * 外层 `<main>` 由 `_shell.tsx` 唯一承接，此处使用居中编辑版心 `<div>`。
 */
export default function ApplyPage() {
  const searchStr = useLocation({ select: (loc) => loc.searchStr });
  const [phase, setPhase] = useState<'form' | 'verify'>('form');
  // 从 AI 味结果页「我要申诉」跳过来：?kind=appeal&handle=xxx 预填（走 Router searchStr 保证 SSR 与水合一致）
  const [kind, setKind] = useState<'whitelist' | 'appeal'>(() => {
    const params = new URLSearchParams(searchStr);
    return params.get('kind') === 'appeal' ? 'appeal' : 'whitelist';
  });
  const [handle, setHandle] = useState(() => {
    const params = new URLSearchParams(searchStr);
    return (
      params
        .get('handle')
        ?.replace(/[^A-Za-z0-9_]/g, '')
        .slice(0, 15) ?? ''
    );
  });
  const [email, setEmail] = useState('');
  const [statement, setStatement] = useState('');
  const [code, setCode] = useState('');
  const [msg, setMsg] = useState<{ text: string; tone: 'info' | 'success' | 'error' } | null>(null);
  const [busy, setBusy] = useState(false);

  const statementLen = statement.length;
  const statementTooShort = statementLen > 0 && statementLen < 8;

  const submitApplication = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setMsg({ text: '提交中…', tone: 'info' });
    try {
      const res = await fetch('/v1/applications', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ handle, email, kind, statement }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string; dev_code?: string };
      if (!res.ok) throw new Error(body.error ?? 'network');
      if (body.dev_code) setCode(body.dev_code);
      setPhase('verify');
      setMsg({ text: `验证码已发送到 ${email}`, tone: 'info' });
    } catch (error) {
      setMsg({
        text: errorText(error instanceof Error ? error.message : 'network'),
        tone: 'error',
      });
    } finally {
      setBusy(false);
    }
  };

  const submitVerify = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setMsg({ text: '验证中…', tone: 'info' });
    try {
      const res = await fetch('/v1/applications/verify', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email, code }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(body.error ?? 'network');
      setMsg({ text: '已进入处理队列。', tone: 'success' });
      setPhase('form');
      setStatement('');
      setCode('');
    } catch (error) {
      setMsg({
        text: errorText(error instanceof Error ? error.message : 'network'),
        tone: 'error',
      });
    } finally {
      setBusy(false);
    }
  };

  const cleanHandle = handle.replace(/^@/, '');

  return (
    <div className="mx-auto max-w-[680px] px-[var(--tone-page-px)] pt-10 pb-16">
      <div className="border-b border-[var(--tone-border-subtle)] pb-5">
        <h1 className="tone-display-heading text-[24px] text-[var(--tone-ink)] sm:text-[28px]">
          提交申请
        </h1>
        <StepIndicator phase={phase} />
      </div>

      <div className="mt-7">
        {phase === 'form' ? (
          <form onSubmit={submitApplication} id="apply-form" className="space-y-5">
            <div className="space-y-2">
              <div className="text-[length:var(--tone-text-sm)] font-medium text-[var(--tone-ink-secondary)]">
                申请类型
              </div>
              <div className="grid gap-2.5 sm:grid-cols-2" role="radiogroup" aria-label="申请类型">
                <KindCard
                  value="whitelist"
                  checked={kind === 'whitelist'}
                  onChange={() => setKind('whitelist')}
                  title="进白名单"
                  desc="博主宣言，公示展示"
                />
                <KindCard
                  value="appeal"
                  checked={kind === 'appeal'}
                  onChange={() => setKind('appeal')}
                  title="申诉误伤"
                  desc="公示条目有误，请复核"
                />
              </div>
            </div>

            <ToneField htmlFor="apply-handle" label="X 账号" required>
              <ToneInput
                id="apply-handle"
                type="text"
                value={handle}
                onChange={(e) => setHandle(e.target.value)}
                placeholder="@账号"
                maxLength={16}
                autoComplete="off"
                aria-label="账号名"
              />
            </ToneField>

            <ToneField htmlFor="apply-email" label="验证邮箱" required>
              <ToneInput
                id="apply-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="邮箱（用于验证）"
                autoComplete="email"
                aria-label="邮箱"
              />
            </ToneField>

            <ToneField
              htmlFor="apply-statement"
              label={kind === 'appeal' ? '申诉理由' : '博主宣言'}
              required
              hint={
                <span
                  className={cn(
                    'tone-tabular whitespace-nowrap',
                    statementTooShort
                      ? 'text-[var(--tone-warning-ink)]'
                      : 'text-[var(--tone-ink-muted)]',
                  )}
                >
                  {statementLen} / 500 · 8–500 字
                </span>
              }
            >
              <ToneTextarea
                id="apply-statement"
                value={statement}
                onChange={(e) => setStatement(e.target.value)}
                rows={4}
                maxLength={500}
                placeholder={
                  kind === 'appeal'
                    ? '说明误伤情况、相关推文或补充证据（8–500 字）'
                    : '填写博主简介、内容方向或推荐理由（8–500 字）'
                }
                aria-label={kind === 'appeal' ? '申诉理由' : '博主宣言'}
              />
            </ToneField>

            <ToneButton type="submit" variant="primary" size="lg" loading={busy} className="w-full">
              提交
            </ToneButton>

            {msg && <StatusMessage id="apply-msg" text={msg.text} tone={msg.tone} />}
          </form>
        ) : (
          <form onSubmit={submitVerify} id="verify-form" className="space-y-5">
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
                disabled={busy}
                onClick={() => {
                  setPhase('form');
                  setMsg(null);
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

            <ToneField htmlFor="verify-code" label="6 位邮箱验证码" required>
              <div className="flex gap-2">
                <ToneInput
                  id="verify-code"
                  type="text"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="6 位验证码"
                  inputMode="numeric"
                  maxLength={6}
                  autoComplete="one-time-code"
                  aria-label="6 位验证码"
                  wrapperClassName="min-w-0 flex-1"
                  className="font-mono tracking-widest"
                />
                <ToneButton type="submit" variant="primary" size="md" loading={busy}>
                  验证
                </ToneButton>
              </div>
            </ToneField>

            {msg && <StatusMessage id="verify-msg" text={msg.text} tone={msg.tone} />}
          </form>
        )}
      </div>
    </div>
  );
}

function StepIndicator({ phase }: { phase: 'form' | 'verify' }) {
  const isVerify = phase === 'verify';
  return (
    <ol aria-label="申请步骤" className="mt-4 flex items-center gap-2.5">
      <li className="flex items-center gap-2">
        <span
          className={cn(
            'tone-tabular inline-flex size-6 shrink-0 items-center justify-center rounded-full border text-[length:var(--tone-text-xs)] font-medium',
            isVerify
              ? 'border-[var(--tone-border)] bg-[var(--tone-bg-subtle)] text-[var(--tone-ink)]'
              : 'border-transparent bg-[var(--tone-primary)] text-[var(--tone-ink-on-primary)]',
          )}
        >
          {isVerify ? (
            <Check className="size-3.5" strokeWidth={1.5} absoluteStrokeWidth aria-hidden="true" />
          ) : (
            '1'
          )}
        </span>
        <span
          className={cn(
            'text-[length:var(--tone-text-sm)] whitespace-nowrap',
            isVerify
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
            isVerify
              ? 'border-transparent bg-[var(--tone-primary)] text-[var(--tone-ink-on-primary)]'
              : 'border-[var(--tone-border)] bg-transparent text-[var(--tone-ink-muted)]',
          )}
        >
          2
        </span>
        <span
          className={cn(
            'text-[length:var(--tone-text-sm)] whitespace-nowrap',
            isVerify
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
