/**
 * 伪人的显示设置：遇到伪人怎么处理、识别范围、要不要标已关注账号。
 * 直接平铺在外部 SettingsGroupCard 中（无内层 .group 卡片套娃）。
 */
import { useEffect, useState } from 'react';
import { ToneSegmentedControl, ToneSwitch } from '../../../../src/components/ui';
import {
  AI_SETTINGS_KEY,
  getAiSettings,
  setAiSettings,
  type AiCheckSettings,
} from '../../../../src/lib/ai-check/client';
import type { UiLanguage } from '../../../../src/lib/platform/i18n';
import { Row } from '../shared';

const COPY = {
  zh: {
    mode: '遇到 AI 号',
    modeHint:
      '已进社区 AI 名单、或你自己测出像 AI 代写的账号，在评论区和时间线上怎么显示。个人白名单里的账号不处理。批量屏蔽在 AI 号页。',
    modes: { off: '不处理', mark: '标记', fold: '折叠' },
    scope: '识别范围',
    scopeHint: '「仅蓝标」按页面上的认证标记判断，不影响水军识别。',
    scopes: { all: '全部', blue: '仅蓝标', skipBlue: '跳过蓝标' },
    markFollowing: '标记已关注账号',
    markFollowingHint:
      '默认关：不把检测结论贴到你关注的人身上。打开后已关注账号也照常标记 / 折叠；个人白名单仍然不处理。',
  },
  en: {
    mode: 'AI accounts',
    modeHint:
      'How accounts on the community AI list, or ones you found AI-heavy, show up in replies and timelines. Personal allowlisted accounts are left alone. Batch blocking lives on the AI page.',
    modes: { off: 'Ignore', mark: 'Mark', fold: 'Fold' },
    scope: 'Scope',
    scopeHint: '“Blue only” uses the verified badge on the page. Spam detection is unaffected.',
    scopes: { all: 'All', blue: 'Blue only', skipBlue: 'Skip blue' },
    markFollowing: 'Mark followed accounts',
    markFollowingHint:
      'Off by default: results are not shown on accounts you follow. Turning it on marks or folds them too; your personal allowlist is still skipped.',
  },
} as const;

export function AiDisplaySettings({ language }: { language: UiLanguage }) {
  const c = COPY[language];
  const [settings, setSettings] = useState<AiCheckSettings | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    const load = (): void => {
      void getAiSettings()
        .then((value) => {
          if (active) setSettings(value);
        })
        .catch(() => undefined);
    };
    load();
    const onChanged = (changes: Record<string, { newValue?: unknown }>, area: string): void => {
      if (area !== 'local' || !(AI_SETTINGS_KEY in changes)) return;
      load();
    };
    browser.storage.onChanged.addListener(onChanged);
    return () => {
      active = false;
      browser.storage.onChanged.removeListener(onChanged);
    };
  }, []);

  if (!settings) return null;

  async function update(patch: Partial<AiCheckSettings>): Promise<void> {
    setSaving(true);
    try {
      setSettings(await setAiSettings(patch));
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <Row label={c.mode} hint={c.modeHint}>
        <ToneSegmentedControl
          ariaLabel={c.mode}
          size="sm"
          value={settings.mode}
          onChange={(mode) => void update({ mode })}
          items={(['off', 'mark', 'fold'] as const).map((mode) => ({
            value: mode,
            label: c.modes[mode],
            disabled: saving,
          }))}
        />
      </Row>
      <Row label={c.scope} hint={c.scopeHint}>
        <ToneSegmentedControl
          ariaLabel={c.scope}
          size="sm"
          value={settings.scope}
          onChange={(scope) => void update({ scope })}
          items={(['all', 'blue', 'skipBlue'] as const).map((scope) => ({
            value: scope,
            label: c.scopes[scope],
            disabled: saving,
          }))}
        />
      </Row>
      <Row label={c.markFollowing} hint={c.markFollowingHint}>
        <ToneSwitch
          checked={settings.markFollowing}
          label={c.markFollowing}
          disabled={saving}
          onCheckedChange={(next) => void update({ markFollowing: next })}
        />
      </Row>
    </>
  );
}
