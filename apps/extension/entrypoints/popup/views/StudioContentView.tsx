import { UI_COPY, type UiLanguage } from '../../../src/lib/platform/i18n';
import { AppIcon, EmptyState, IconButton } from './shared';

interface StudioContentViewProps {
  language: UiLanguage;
  onOpenSettings: () => void;
}

const COPY = {
  zh: {
    title: '内容漏斗',
    empty: '打开 X 内容分析页（90 天）读取 15 项指标',
    emptyHint:
      '页面加载时自动在本地收进近 90 天最多 1,000 条帖子的涨粉、主页访问、详情展开、外链点击与收藏分享。',
    openContent: '打开 X 内容分析（90 天）',
  },
  en: {
    title: 'Content funnel',
    empty: 'Open X Content analytics (90D) to load 15 metrics',
    emptyHint:
      'Passively reads up to 1,000 posts with follows, profile visits, detail expands and URL clicks on device.',
    openContent: 'Open X Content analytics (90D)',
  },
} as const;

async function openXUrl(url: string): Promise<void> {
  try {
    const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
    if (tab?.id && /^https:\/\/(www\.)?x\.com\//.test(tab.url ?? '')) {
      await browser.tabs.update(tab.id, { url });
      return;
    }
    await browser.tabs.create({ url, active: true });
  } catch {
    window.open(url, '_blank', 'noopener');
  }
}

export default function StudioContentView({ language, onOpenSettings }: StudioContentViewProps) {
  const c = COPY[language];
  const t = UI_COPY[language];

  return (
    <div className="view studio-view">
      <div className="view-bar">
        <span className="view-title">{c.title}</span>
        <div className="view-tools">
          <IconButton icon="settings" label={t.studioSettings} onClick={onOpenSettings} />
        </div>
      </div>
      <EmptyState
        hint={c.emptyHint}
        extra={
          <button
            type="button"
            className="primary-btn"
            onClick={() =>
              void openXUrl(
                'https://x.com/i/account_analytics/content?type=all&sort=impressions&dir=desc&days=90',
              )
            }
          >
            <span>{c.openContent}</span>
            <AppIcon name="external" size={14} />
          </button>
        }
      >
        {c.empty}
      </EmptyState>
    </div>
  );
}
