import { ArrowRight, ExternalLink } from 'lucide-react';
import { CHROME_STORE_URL, FIREFOX_STORE_URL } from '../site';
import { ToneButton } from './ui/button';

/**
 * 双商店安装入口（严格 Router-free：纯 `<a>`，保障 vitest renderToString 独立渲染）：
 * - 主操作 Pure Ink Monochrome (`primary`) + 次操作纸面描边 (`secondary`)
 * - 采用 Tone UI v1.2 Apple G² 超椭圆圆角与 `--tone-control-h-*` 高度阶梯
 */
export function InstallButtons({
  chromeLabel = 'Chrome 商店一键安装',
  firefoxLabel = 'Firefox 商店一键安装',
  size = 'md',
}: {
  chromeLabel?: string;
  firefoxLabel?: string;
  size?: 'sm' | 'md' | 'lg';
}) {
  return (
    <>
      <ToneButton
        variant="primary"
        size={size}
        render={<a href={CHROME_STORE_URL} target="_blank" rel="noopener noreferrer" />}
      >
        <span>{chromeLabel}</span>
        <ArrowRight className="size-4" strokeWidth={1.5} absoluteStrokeWidth aria-hidden="true" />
      </ToneButton>
      <ToneButton
        variant="secondary"
        size={size}
        render={
          <a
            href={FIREFOX_STORE_URL}
            target="_blank"
            rel="noopener noreferrer"
            title="Firefox 附加组件（AMO）官方条目 FeedSieve 福滤娃"
          />
        }
      >
        <span>{firefoxLabel}</span>
        <ExternalLink
          className="size-3.5 text-[var(--tone-ink-muted)]"
          strokeWidth={1.5}
          absoluteStrokeWidth
          aria-hidden="true"
        />
      </ToneButton>
    </>
  );
}

/** 行内小入口（Router-free）：一句提示后并列 Chrome / Firefox */
export function StoreLinks({ label }: { label: string }) {
  const link =
    'tone-focus rounded-[var(--tone-radius-sm)] font-medium text-[var(--tone-ink)] underline-offset-4 hover:underline';
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <span>{label}：</span>
      <a href={CHROME_STORE_URL} target="_blank" rel="noopener noreferrer" className={link}>
        Chrome
      </a>
      <span aria-hidden="true" className="text-[var(--tone-ink-faint)]">
        /
      </span>
      <a href={FIREFOX_STORE_URL} target="_blank" rel="noopener noreferrer" className={link}>
        Firefox
      </a>
    </span>
  );
}
