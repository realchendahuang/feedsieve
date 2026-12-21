// @vitest-environment happy-dom
import React, { act } from 'react';
import ReactDOM from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_COMMUNITY_SETTINGS } from '../../../../src/lib/community/community-settings';
import type { KeywordPackCatalog } from '../../../../src/lib/detection/keyword-packs';
import type { KeywordRuleSettings } from '../../../../src/lib/detection/keyword-rules';
import { COMMUNITY_PACKS_STORAGE_KEY } from '../../../../src/lib/packs/pack-subscriptions';
import { SAFETY_BUDGET_OVERRIDE_KEY } from '../../../../src/lib/queue/block-safety';
import type { CustomFilterRule } from '../../../../src/lib/settings/custom-filter-rules';
import { CUSTOM_FILTER_RULES_KEY } from '../../../../src/lib/settings/custom-filter-rules';
import { STUDIO_SETTINGS_KEY } from '../../../../src/lib/studio/studio-store';
import BackupRow from './BackupRow';

const CATALOG: KeywordPackCatalog = {
  schema_version: 1,
  pack_version: '2026.12.20.1',
  generated_at: null,
  packs: [
    {
      id: 'adult_gray_traffic',
      name: { zh: '黄推', en: 'Adult' },
      description: { zh: '描述', en: 'Desc' },
      source_refs: [],
      rules: [{ id: 'rule_a', phrase: 'test', name: { zh: '规则A', en: 'Rule A' } }],
    },
  ],
};

const BASE_KEYWORD_RULES: KeywordRuleSettings = {
  subscriptionDefaultsVersion: 4,
  customRules: [],
  subscribedCategoryIds: ['adult_gray_traffic'],
  disabledOfficialRuleIds: [],
};

const RULE_LOCAL: CustomFilterRule = {
  id: 'cr_local',
  name: '本地折叠规则',
  enabled: true,
  action: 'fold',
  applyOn: 'replies',
  bioContains: 'telegram',
};

const RULE_INCOMING: CustomFilterRule = {
  id: 'cr_incoming',
  name: '导入标黄规则',
  enabled: true,
  action: 'mark',
  applyOn: 'search',
  minFollowers: 500,
};

let stored: Record<string, unknown>;
let mounted: Array<{ unmount: () => void }> = [];

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  stored = {
    [CUSTOM_FILTER_RULES_KEY]: [RULE_LOCAL],
  };
  mounted = [];
  vi.stubGlobal('browser', {
    storage: {
      local: {
        get: vi.fn(async (key?: string | string[]) => {
          if (typeof key === 'string') return key in stored ? { [key]: stored[key] } : {};
          if (Array.isArray(key)) {
            const out: Record<string, unknown> = {};
            for (const k of key) if (k in stored) out[k] = stored[k];
            return out;
          }
          return { ...stored };
        }),
        set: vi.fn(async (patch: Record<string, unknown>) => {
          Object.assign(stored, patch);
        }),
      },
      onChanged: { addListener: vi.fn(), removeListener: vi.fn() },
    },
  });
});

afterEach(async () => {
  await act(async () => {
    for (const root of mounted.splice(0)) root.unmount();
  });
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

async function mountRow(): Promise<HTMLElement> {
  const el = document.createElement('div');
  document.body.append(el);
  const root = ReactDOM.createRoot(el);
  mounted.push(root);
  await act(async () => {
    root.render(
      <BackupRow
        language="zh"
        keywordRules={BASE_KEYWORD_RULES}
        setKeywordRules={vi.fn()}
        catalog={CATALOG}
        community={DEFAULT_COMMUNITY_SETTINGS}
        onUpdateCommunity={vi.fn().mockResolvedValue(undefined)}
        onLanguageChange={vi.fn()}
      />,
    );
    await new Promise((r) => setTimeout(r, 10));
  });
  return el;
}

describe('BackupRow customFilterRules', () => {
  it('导出包含 customFilterRules', async () => {
    let exportedBlob: Blob | null = null;
    const createObjectURL = vi.spyOn(URL, 'createObjectURL').mockImplementation((obj) => {
      exportedBlob = obj as Blob;
      return 'blob:backup-test';
    });
    const revokeObjectURL = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined);

    const el = await mountRow();
    const exportBtn = [...el.querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => b.textContent?.trim() === '导出',
    )!;
    await act(async () => {
      exportBtn.click();
      await new Promise((r) => setTimeout(r, 20));
    });

    expect(exportedBlob).not.toBeNull();
    const json = JSON.parse(await exportedBlob!.text()) as {
      customFilterRules?: CustomFilterRule[];
    };
    expect(json.customFilterRules).toEqual([RULE_LOCAL]);

    createObjectURL.mockRestore();
    revokeObjectURL.mockRestore();
    clickSpy.mockRestore();
  });

  it('导入仅包含 customFilterRules 时加载本机规则预览并按合并/替换保存', async () => {
    const el = await mountRow();
    const fileInput = el.querySelector<HTMLInputElement>('input[type="file"]')!;
    const doc = {
      format: 'feedsieve-personal-config',
      schemaVersion: 2,
      exportedAt: '2026-12-20T00:00:00.000Z',
      keywordRules: {
        customPhrases: [],
        knownCategoryIds: ['adult_gray_traffic'],
        subscribedCategoryIds: ['adult_gray_traffic'],
        disabledOfficialRuleIds: [],
      },
      preferences: {
        uiLanguage: 'zh',
        communityEnabled: true,
        markStrength: 'standard',
      },
      customFilterRules: [RULE_INCOMING],
    };

    const file = new File([JSON.stringify(doc)], 'backup.json', { type: 'application/json' });
    Object.defineProperty(fileInput, 'files', {
      configurable: true,
      value: [file],
    });

    await act(async () => {
      fileInput.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 20));
    });

    expect(el.textContent).toContain('自定义过滤规则（1 条）');

    const mergeBtn = [...el.querySelectorAll<HTMLButtonElement>('.import-preview button')].find(
      (b) => b.textContent?.trim() === '合并导入',
    )!;
    await act(async () => {
      mergeBtn.click();
      await new Promise((r) => setTimeout(r, 20));
    });

    expect(stored[CUSTOM_FILTER_RULES_KEY]).toEqual([RULE_LOCAL, RULE_INCOMING]);
  });

  it('替换导入仅含空数组 customFilterRules 时也会清空本机规则', async () => {
    const el = await mountRow();
    const fileInput = el.querySelector<HTMLInputElement>('input[type="file"]')!;
    const doc = {
      format: 'feedsieve-personal-config',
      schemaVersion: 2,
      exportedAt: '2026-12-20T00:00:00.000Z',
      keywordRules: {
        customPhrases: [],
        knownCategoryIds: ['adult_gray_traffic'],
        subscribedCategoryIds: ['adult_gray_traffic'],
        disabledOfficialRuleIds: [],
      },
      preferences: {
        uiLanguage: 'zh',
        communityEnabled: true,
        markStrength: 'standard',
      },
      customFilterRules: [],
    };
    const file = new File([JSON.stringify(doc)], 'backup-empty.json', {
      type: 'application/json',
    });
    Object.defineProperty(fileInput, 'files', { configurable: true, value: [file] });

    await act(async () => {
      fileInput.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 20));
    });

    const replaceBtn = [...el.querySelectorAll<HTMLButtonElement>('.import-preview button')].find(
      (b) => b.textContent?.trim() === '替换导入',
    )!;
    await act(async () => {
      replaceBtn.click();
      await new Promise((r) => setTimeout(r, 20));
    });

    expect(stored[CUSTOM_FILTER_RULES_KEY]).toEqual([]);
  });

  it('导出与原子导入补齐 studioSettings / blockSafetyBudget / communityPackSubscriptions，且单次 set 落盘', async () => {
    const samplePack = {
      schema_version: 1 as const,
      id: 'zh_promo_pack',
      kind: 'filter' as const,
      version: '2026.12.20.1',
      name: { zh: '测试过滤包', en: 'Test pack' },
      description: { zh: '测试', en: 'Test' },
      category: 'traffic_impersonation',
      maintainer: { name: 'FeedSieve' },
      license: 'MIT',
      default_action: 'mark' as const,
      rules: [{ id: 'r1', name: { zh: '引流词' }, phrase: '加电报群' }],
    };
    stored[STUDIO_SETTINGS_KEY] = { homeSidebarCard: true, pageEnhancements: false };
    stored[SAFETY_BUDGET_OVERRIDE_KEY] = { dailyLimit: 650 };
    stored[COMMUNITY_PACKS_STORAGE_KEY] = {
      version: 1,
      indexCache: null,
      subscriptions: {
        zh_promo_pack: {
          id: 'zh_promo_pack',
          kind: 'filter',
          enabled: true,
          actionOverride: 'fold',
          pack: samplePack,
          subscribedAt: 1000,
          fetchedAt: 1000,
          sourceUrl: 'https://feedsieve.win/v1/packs/zh_promo_pack.json',
        },
      },
    };

    let exportedBlob: Blob | null = null;
    const createObjectURL = vi.spyOn(URL, 'createObjectURL').mockImplementation((obj) => {
      exportedBlob = obj as Blob;
      return 'blob:backup-full';
    });
    const revokeObjectURL = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined);

    const el = await mountRow();
    const exportBtn = [...el.querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => b.textContent?.trim() === '导出',
    )!;
    await act(async () => {
      exportBtn.click();
      await new Promise((r) => setTimeout(r, 20));
    });

    const exportedText = await exportedBlob!.text();
    const exportedJson = JSON.parse(exportedText) as {
      studioSettings?: { homeSidebarCard: boolean; pageEnhancements: boolean };
      blockSafetyBudget?: number | null;
      communityPackSubscriptions?: Record<string, { id: string; actionOverride?: string }>;
    };
    expect(exportedJson.studioSettings).toEqual({
      homeSidebarCard: true,
      pageEnhancements: false,
    });
    expect(exportedJson.blockSafetyBudget).toBe(650);
    expect(exportedJson.communityPackSubscriptions?.zh_promo_pack?.actionOverride).toBe('fold');

    // 清空当前存储后再导入：验证单次 browser.storage.local.set 原子恢复全部键
    stored = {};
    const setMock = vi.mocked(browser.storage.local.set);
    setMock.mockClear();

    const fileInput = el.querySelector<HTMLInputElement>('input[type="file"]')!;
    const file = new File([exportedText], 'full-backup.json', { type: 'application/json' });
    Object.defineProperty(fileInput, 'files', { configurable: true, value: [file] });
    await act(async () => {
      fileInput.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 20));
    });

    const replaceBtn = [...el.querySelectorAll<HTMLButtonElement>('.import-preview button')].find(
      (b) => b.textContent?.trim() === '替换导入',
    )!;
    await act(async () => {
      replaceBtn.click();
      await new Promise((r) => setTimeout(r, 20));
    });

    expect(setMock).toHaveBeenCalledTimes(1);
    expect(stored[STUDIO_SETTINGS_KEY]).toEqual({
      homeSidebarCard: true,
      pageEnhancements: false,
    });
    expect(stored[SAFETY_BUDGET_OVERRIDE_KEY]).toEqual({ dailyLimit: 650 });
    expect(
      (
        stored[COMMUNITY_PACKS_STORAGE_KEY] as {
          subscriptions: Record<string, { actionOverride?: string }>;
        }
      ).subscriptions.zh_promo_pack?.actionOverride,
    ).toBe('fold');

    createObjectURL.mockRestore();
    revokeObjectURL.mockRestore();
    clickSpy.mockRestore();
  });
});
