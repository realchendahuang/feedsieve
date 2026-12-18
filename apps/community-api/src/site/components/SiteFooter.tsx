import { Link } from '@tanstack/react-router';
import { CHROME_STORE_URL, FIREFOX_STORE_URL, GITHUB_URL, SITE_NAME } from '../site';

const LINK_CLS =
  'tone-focus rounded-[var(--tone-radius-sm)] text-[length:var(--tone-text-sm)] font-normal text-[var(--tone-ink-secondary)] no-underline transition-colors duration-[var(--tone-dur-micro)] hover:text-[var(--tone-ink)]';

/**
 * 全站单层编辑式页脚（对齐 Tone UI v1.2 & tonenote.chendahuang.com/zh/ai）：
 * 简洁品牌标识 + 内联核心链接 + 版权与 MiSans VF 致谢，杜绝 3 列 SaaS 营销堆砌。
 */
export function SiteFooter() {
  return (
    <footer className="border-t border-[var(--tone-border-subtle)] bg-[var(--tone-bg)]">
      <div className="mx-auto flex max-w-[1320px] flex-col gap-4 px-[var(--tone-page-px)] py-8 sm:flex-row sm:items-center sm:justify-between">
        {/* 左侧：品牌与版权 */}
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[length:var(--tone-text-sm)] text-[var(--tone-ink-muted)]">
          <Link
            to="/"
            className="tone-focus inline-flex items-center gap-2 rounded-[var(--tone-radius-sm)] font-medium text-[var(--tone-ink)] no-underline"
          >
            <img
              src="/assets/avatar.png"
              alt=""
              width={20}
              height={20}
              className="size-5 rounded-full border border-[var(--tone-border-subtle)]"
            />
            <span>{SITE_NAME}</span>
          </Link>
          <span aria-hidden="true" className="text-[var(--tone-ink-faint)]">
            ·
          </span>
          <span>
            © 2026{' '}
            <a
              href="https://x.com/realchendahuang"
              target="_blank"
              rel="noopener noreferrer"
              className="tone-focus rounded-[var(--tone-radius-sm)] text-[var(--tone-ink-secondary)] no-underline underline-offset-4 hover:text-[var(--tone-ink)] hover:underline"
            >
              @realchendahuang
            </a>
          </span>
          <span aria-hidden="true" className="text-[var(--tone-ink-faint)]">
            ·
          </span>
          <span>MIT</span>
          <span aria-hidden="true" className="text-[var(--tone-ink-faint)]">
            ·
          </span>
          <span>MiSans VF</span>
        </div>

        {/* 右侧：克制内联导航 */}
        <nav aria-label="页脚链接" className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <a href={CHROME_STORE_URL} target="_blank" rel="noopener noreferrer" className={LINK_CLS}>
            Chrome
          </a>
          <a
            href={FIREFOX_STORE_URL}
            target="_blank"
            rel="noopener noreferrer"
            className={LINK_CLS}
          >
            Firefox
          </a>
          <Link to="/hot" className={LINK_CLS}>
            热榜
          </Link>
          <Link to="/creators" className={LINK_CLS}>
            创作者
          </Link>
          <Link to="/packs" className={LINK_CLS}>
            规则包
          </Link>
          <Link to="/ai" className={LINK_CLS}>
            AI 广场
          </Link>
          <Link to="/lists/blacklist" className={LINK_CLS}>
            名单公示
          </Link>
          <Link to="/lists/apply" className={LINK_CLS}>
            申请与申诉
          </Link>
          <Link to="/guide" className={LINK_CLS}>
            指南
          </Link>
          <a href={GITHUB_URL} target="_blank" rel="noopener noreferrer" className={LINK_CLS}>
            GitHub
          </a>
          <a
            href={`${GITHUB_URL}/blob/main/PRIVACY.md`}
            target="_blank"
            rel="noopener noreferrer"
            className={LINK_CLS}
          >
            隐私
          </a>
          <a
            href={`${GITHUB_URL}/blob/main/DISCLAIMER.md`}
            target="_blank"
            rel="noopener noreferrer"
            className={LINK_CLS}
          >
            免责声明
          </a>
        </nav>
      </div>
    </footer>
  );
}
