import { UI_COPY, type UiLanguage } from '../../../src/lib/platform/i18n';
import { AppIcon, EmptyState, IconButton } from './shared';

interface StudioOverviewViewProps {
  language: UiLanguage;
  onOpenSettings: () => void;
}

const COPY = {
  zh: {
    title: '创作概览',
    empty: '打开 X 创作者工作室同步数据',
    emptyHint:
      '进入 X 数据分析概览、内容与原创内容奖励页时，扩展会仅在本机被动记录数据，绝不后台轮询。',
    openOverview: '打开 X 数据分析概览',
    openRewards: '打开 X 原创内容奖励',
  },
  en: {
    title: 'Overview',
    empty: 'Open X Creator Studio to sync locally',
    emptyHint:
      'Data is captured passively on this device only when you visit Analytics or Rewards pages.',
    openOverview: 'Open X Analytics overview',
    openRewards: 'Open X Original Content Rewards',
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

export default function StudioOverviewView({ language, onOpenSettings }: StudioOverviewViewProps) {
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
          <div className="studio-empty-actions">
            <button
              type="button"
              className="primary-btn"
              onClick={() => void openXUrl('https://x.com/i/account_analytics/overview')}
            >
              <span>{c.openOverview}</span>
              <AppIcon name="external" size={14} />
            </button>
            <button
              type="button"
              className="secondary-btn"
              onClick={() => void openXUrl('https://x.com/i/jf/creators/original_content_rewards')}
            >
              <span>{c.openRewards}</span>
              <AppIcon name="external" size={14} />
            </button>
          </div>
        }
      >
        {c.empty}
      </EmptyState>
    </div>
  );
}
