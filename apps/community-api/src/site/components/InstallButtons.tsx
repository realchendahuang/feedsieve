import { ArrowRight, ExternalLink } from 'lucide-react';
import { CHROME_STORE_URL, FIREFOX_STORE_URL } from '../site';

/**
 * 双商店安装入口：主操作 Pure Ink Monochrome（obsidian）+ 次操作浮起纯白面描边，
 * 遵循 Tone UI v12.0 不对称按压回弹与双环焦点。
 */
const SIZE = {
  sm: 'h-9 px-5 text-[length:var(--tone-text-sm)]',
  md: 'h-10 px-6 text-[length:var(--tone-text-caption)]',
  lg: 'h-11 px-7 text-[length:var(--tone-text-base)]',
} as const;

export function InstallButtons({
  chromeLabel = 'Chrome 商店一键安装',
  firefoxLabel = 'Firefox 商店一键安装',
  size = 'md',
}: {
  chromeLabel?: string;
  firefoxLabel?: string;
  size?: keyof typeof SIZE;
}) {
  const pill = SIZE[size];
  return (
    <>
      <a
        href={CHROME_STORE_URL}
        target="_blank"
        rel="noopener noreferrer"
        className={`tone-pressable tone-bevel-cta tone-focus inline-flex ${pill} items-center justify-center gap-2 rounded-full bg-primary font-medium text-primary-foreground no-underline shadow-[var(--tone-bevel-primary)] transition-colors hover:bg-[var(--tone-primary-hover)]`}
      >
        <span>{chromeLabel}</span>
        <ArrowRight className="size-4" strokeWidth={1.5} />
      </a>
      <a
        href={FIREFOX_STORE_URL}
        target="_blank"
        rel="noopener noreferrer"
        title="Firefox 附加组件（AMO）官方条目 FeedSieve 福滤娃"
        className={`tone-pressable tone-focus inline-flex ${pill} items-center justify-center gap-2 rounded-full border border-[var(--tone-border-strong)] bg-surface font-medium text-ink no-underline shadow-[var(--tone-shadow-xs)] transition-colors hover:border-[var(--tone-border-control)] hover:bg-wash`}
      >
        <span>{firefoxLabel}</span>
        <ExternalLink className="size-3.5 text-fog" strokeWidth={1.5} />
      </a>
    </>
  );
}

/** 行内小入口：一句说明后面并列 Chrome / Firefox，两处「装扩展自动折叠」共用 */
export function StoreLinks({ label }: { label: string }) {
  const link = 'font-medium text-ink underline-offset-2 hover:underline';
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <span>{label}：</span>
      <a href={CHROME_STORE_URL} target="_blank" rel="noopener noreferrer" className={link}>
        Chrome
      </a>
      <span aria-hidden className="text-fog">
        /
      </span>
      <a href={FIREFOX_STORE_URL} target="_blank" rel="noopener noreferrer" className={link}>
        Firefox
      </a>
    </span>
  );
}
