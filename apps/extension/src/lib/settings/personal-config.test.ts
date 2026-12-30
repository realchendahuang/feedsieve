import { describe, expect, it } from 'vitest';
import { BUNDLED_KEYWORD_PACK_CATALOG } from '../detection/keyword-packs';
import {
  createPersonalConfigDocument,
  MAX_PERSONAL_CONFIG_BYTES,
  parsePersonalConfigDocument,
  PERSONAL_CONFIG_FORMAT,
  preparePersonalConfigImport,
  serializePersonalConfigDocument,
  type PersonalConfigContext,
  type PersonalConfigDocument,
} from './personal-config';

function context(overrides: Partial<PersonalConfigContext> = {}): PersonalConfigContext {
  return {
    keywordRules: {
      subscriptionDefaultsVersion: 3,
      subscribedCategoryIds: BUNDLED_KEYWORD_PACK_CATALOG.packs.map((pack) => pack.id),
      disabledOfficialRuleIds: [],
      customRules: [],
    },
    community: { enabled: true, strength: 'standard' },
    language: 'zh',
    catalog: BUNDLED_KEYWORD_PACK_CATALOG,
    ...overrides,
  };
}

function document(overrides: Partial<PersonalConfigDocument> = {}): PersonalConfigDocument {
  return {
    format: PERSONAL_CONFIG_FORMAT,
    schemaVersion: 1,
    exportedAt: '2026-09-02T00:00:00.000Z',
    keywordRules: {
      customPhrases: ['我的关键词'],
      knownCategoryIds: BUNDLED_KEYWORD_PACK_CATALOG.packs.map((pack) => pack.id),
      subscribedCategoryIds: BUNDLED_KEYWORD_PACK_CATALOG.packs.map((pack) => pack.id),
      disabledOfficialRuleIds: [],
    },
    preferences: { uiLanguage: 'zh', communityEnabled: true, markStrength: 'standard' },
    ...overrides,
  };
}

describe('个人配置备份与迁移', () => {
  it('只导出个人过滤配置，不包含社区上传授权或动作记录', () => {
    const value = createPersonalConfigDocument(
      context({
        keywordRules: {
          subscriptionDefaultsVersion: 3,
          subscribedCategoryIds: ['adult_gray_traffic'],
          disabledOfficialRuleIds: ['adult-profile-collect-benefits'],
          customRules: [
            { id: 'one', phrase: '  我的词  ', createdAt: 100 },
            { id: 'two', phrase: '我的词', createdAt: 200 },
          ],
        },
        community: { enabled: false, strength: 'deep_clean' },
        language: 'en',
      }),
      '2026-09-02T00:00:00.000Z',
    );

    expect(value).toEqual({
      format: PERSONAL_CONFIG_FORMAT,
      schemaVersion: 2,
      exportedAt: '2026-09-02T00:00:00.000Z',
      keywordRules: {
        customPhrases: ['我的词'],
        knownCategoryIds: BUNDLED_KEYWORD_PACK_CATALOG.packs.map((pack) => pack.id),
        subscribedCategoryIds: ['adult_gray_traffic'],
        disabledOfficialRuleIds: ['adult-profile-collect-benefits'],
      },
      preferences: { uiLanguage: 'en', communityEnabled: false, markStrength: 'deep_clean' },
    });
    expect(serializePersonalConfigDocument(value)).not.toContain('autoContribute');
    expect(serializePersonalConfigDocument(value)).not.toContain('installationId');
  });

  it('拒绝损坏、未知版本、非法字段和超大文件', () => {
    expect(parsePersonalConfigDocument('{')).toEqual({ ok: false, error: 'invalid_json' });
    expect(
      parsePersonalConfigDocument(JSON.stringify({ format: 'other', schemaVersion: 1 })),
    ).toEqual({
      ok: false,
      error: 'invalid_format',
    });
    expect(
      parsePersonalConfigDocument(JSON.stringify({ ...document(), schemaVersion: 9 })),
    ).toEqual({ ok: false, error: 'unsupported_version' });
    expect(
      parsePersonalConfigDocument(
        JSON.stringify({
          ...document(),
          keywordRules: { ...document().keywordRules, customPhrases: [''] },
        }),
      ),
    ).toEqual({ ok: false, error: 'invalid_payload' });
    expect(
      parsePersonalConfigDocument(
        JSON.stringify({
          ...document(),
          keywordRules: {
            ...document().keywordRules,
            customPhrases: Array.from({ length: 81 }, (_, index) => `词${index}`),
          },
        }),
      ),
    ).toEqual({ ok: false, error: 'invalid_payload' });
    expect(
      parsePersonalConfigDocument(
        JSON.stringify({
          ...document(),
          preferences: { ...document().preferences, uiLanguage: 'ja' },
        }),
      ),
    ).toEqual({ ok: false, error: 'invalid_payload' });
    expect(
      parsePersonalConfigDocument(
        JSON.stringify({
          ...document(),
          preferences: { ...document().preferences, markStrength: 'maximum' },
        }),
      ),
    ).toEqual({ ok: false, error: 'invalid_payload' });
    expect(parsePersonalConfigDocument('a'.repeat(MAX_PERSONAL_CONFIG_BYTES + 1))).toEqual({
      ok: false,
      error: 'file_too_large',
    });
  });

  it('接受重复文本但以现有匹配归一化规则去重', () => {
    const result = parsePersonalConfigDocument(
      JSON.stringify({
        ...document(),
        keywordRules: {
          ...document().keywordRules,
          customPhrases: ['ＡＢＣ', 'abc', '  abc  ', '不同词'],
        },
      }),
    );

    expect(result).toEqual(
      expect.objectContaining({
        ok: true,
        document: expect.objectContaining({
          keywordRules: expect.objectContaining({ customPhrases: ['ＡＢＣ', '不同词'] }),
        }),
      }),
    );
  });

  it('导入时按实际关键词归一化去重，并保留新增分类的本机默认状态', () => {
    const source = document({
      keywordRules: {
        customPhrases: ['ＡＢＣ', 'abc', '新词'],
        knownCategoryIds: ['adult_gray_traffic', 'removed-category'],
        subscribedCategoryIds: [],
        disabledOfficialRuleIds: ['adult-profile-collect-benefits', 'removed_rule'],
      },
      preferences: { uiLanguage: 'en', communityEnabled: false, markStrength: 'deep_clean' },
    });
    const current = context({
      keywordRules: {
        subscriptionDefaultsVersion: 3,
        subscribedCategoryIds: BUNDLED_KEYWORD_PACK_CATALOG.packs.map((pack) => pack.id),
        disabledOfficialRuleIds: [],
        customRules: [{ id: 'kept', phrase: 'abc', createdAt: 10 }],
      },
    });

    const prepared = preparePersonalConfigImport(source, current, 'merge', {
      now: () => 20,
      makeRuleId: () => 'new-id',
    });

    expect(prepared.preview.customRules).toMatchObject({
      backupCount: 2,
      addedCount: 1,
      alreadyPresentCount: 1,
      resultCount: 2,
    });
    expect(prepared.preview.ignoredRuleIds).toEqual(['removed_rule']);
    expect(prepared.preview.ignoredCategoryIds).toEqual(['removed-category']);
    expect(prepared.next?.keywordRules.customRules).toEqual([
      { id: 'kept', phrase: 'abc', createdAt: 10 },
      { id: 'new-id', phrase: '新词', createdAt: 20 },
    ]);
    expect(prepared.next?.keywordRules.subscribedCategoryIds).not.toContain('adult_gray_traffic');
    // 备份不知晓的新默认包（crypto_giveaway_scams）保留本机默认订阅状态；
    // adult 是备份显式取消过的分类，备份偏好为准 -> 从订阅列表移除
    expect(prepared.next?.keywordRules.subscribedCategoryIds).toEqual(['crypto_giveaway_scams']);
    expect(prepared.next?.keywordRules.disabledOfficialRuleIds).toEqual([
      'adult-profile-collect-benefits',
    ]);
    expect(prepared.next?.preferences).toEqual(source.preferences);

    let replacementId = 0;
    const replaced = preparePersonalConfigImport(source, current, 'replace', {
      now: () => 30,
      makeRuleId: () => `restored-${++replacementId}`,
    });
    expect(replaced.next?.keywordRules.customRules).toEqual([
      { id: 'restored-1', phrase: 'ＡＢＣ', createdAt: 30 },
      { id: 'restored-2', phrase: '新词', createdAt: 30 },
    ]);
    expect(replaced.next?.keywordRules.subscribedCategoryIds).not.toContain('adult_gray_traffic');
    // 替换语义：备份不知晓的新默认包保留本机状态，被移除的旧分类不会带回来
    expect(replaced.next?.keywordRules.subscribedCategoryIds).toEqual(['crypto_giveaway_scams']);
    expect(replaced.next?.keywordRules.disabledOfficialRuleIds).toEqual([
      'adult-profile-collect-benefits',
    ]);
    expect(replaced.next?.preferences).toEqual(source.preferences);
  });

  it('合并超过 80 条时只给预览，替换仍可安全恢复备份', () => {
    const current = context({
      keywordRules: {
        subscriptionDefaultsVersion: 3,
        subscribedCategoryIds: [],
        disabledOfficialRuleIds: [],
        customRules: Array.from({ length: 80 }, (_, index) => ({
          id: `local-${index}`,
          phrase: `本机词${index}`,
          createdAt: index,
        })),
      },
    });
    const source = document({
      keywordRules: {
        ...document().keywordRules,
        customPhrases: ['备份词'],
      },
    });

    const merged = preparePersonalConfigImport(source, current, 'merge');
    const replaced = preparePersonalConfigImport(source, current, 'replace', {
      now: () => 1,
      makeRuleId: () => 'restored',
    });

    expect(merged.preview.customRules.exceedsLimit).toBe(true);
    expect(merged.next).toBeNull();
    expect(replaced.preview.customRules.exceedsLimit).toBe(false);
    expect(replaced.preview.customRules.removedCount).toBe(80);
    expect(replaced.next?.keywordRules.customRules).toEqual([
      { id: 'restored', phrase: '备份词', createdAt: 1 },
    ]);
  });

  it('配置文件解析后仍可得到稳定、可导入的纯数据', () => {
    const source = createPersonalConfigDocument(context(), '2026-09-02T00:00:00.000Z');
    expect(parsePersonalConfigDocument(serializePersonalConfigDocument(source))).toEqual({
      ok: true,
      document: source,
    });
  });

  it('v2 支持完整纯偏好设置导入导出，且兼容 v1 备份（缺省分区不改写本机设置）', () => {
    const fullCtx = context({
      uiSettings: {
        cleanUi: true,
        hideForYou: true,
        hideTrends: false,
        hideWhoToFollow: true,
        hidePromoted: false,
        hidePromoteButton: false,
        hideGrok: true,
        dimPremiumReplies: false,
        systemFont: true,
        hideMetrics: true,
        searchDefaultLatest: false,
        wideTimeline: false,
        actionMediaDownload: false,
        themeMode: 'system',
      },
      composeSchedule: {
        composeHelper: false,
        articleHelper: true,
        windows: [{ id: 'w1', days: [1, 3, 5], start: '09:00', end: '11:00', perHour: 2 }],
        minGapMinutes: 30,
        leadMinutes: 10,
        randomize: false,
        horizonDays: 7,
      },
      modules: {
        hot: true,
        profile: false,
        write: true,
        aiCheck: false,
        filter: true,
        shareMenu: false,
      },
      searchAssist: {
        enabled: false,
        sidebarChannels: false,
        prefs: {
          allWords: 'ai',
          exactPhrase: '',
          anyWords: '',
          noneWords: '',
          hashtags: '',
          language: 'zh',
          to: '',
          mention: '',
          timeRange: 'custom',
          since: '2026-01-01',
          until: '',
          minReplies: '',
          minRetweets: '',
          minLikes: '10',
          content: 'images',
          replies: 'exclude',
          excludeRetweets: true,
          verifiedOnly: false,
          followsOnly: true,
          near: '',
          within: '',
          unit: 'km',
          sort: 'live',
          raw: '',
        },
        savedChannels: [
          {
            id: 'ch-ai',
            name: '中文 AI 高赞',
            color: 'blue',
            query: {
              allWords: 'AI Agent',
              exactPhrase: '',
              anyWords: '',
              noneWords: '',
              hashtags: '',
              language: 'zh',
              from: '',
              to: '',
              mention: '',
              timeRange: '7d',
              since: '',
              until: '',
              minReplies: '',
              minRetweets: '',
              minLikes: '500',
              content: 'any',
              replies: 'exclude',
              excludeRetweets: false,
              verifiedOnly: false,
              followsOnly: false,
              near: '',
              within: '',
              unit: 'km',
              sort: 'top',
              raw: '',
            },
            createdAt: 1000,
            updatedAt: 2000,
          },
        ],
      },
      insight: { badges: false, profileLine: true },
      aiDisplay: { mode: 'fold', scope: 'blue', markFollowing: true },
      shareSettings: { nativeLinkClean: 'preview', previewProvider: 'fxtwitter' },
      tweetShotPrefs: {
        frame: 'dark',
        cleanMode: false,
        anonymizeReplies: true,
        showSourceUrl: false,
        showQrCode: true,
        autoExpandMore: false,
      },
    });

    const exported = createPersonalConfigDocument(fullCtx, '2026-11-18T00:00:00.000Z');
    const serialized = serializePersonalConfigDocument(exported);
    expect(serialized).not.toContain('blockedAccounts');
    expect(serialized).not.toContain('scheduledPosts');
    expect(serialized).not.toContain('articleBackups');

    const parsed = parsePersonalConfigDocument(serialized);
    expect(parsed).toEqual({ ok: true, document: exported });
    if (!parsed.ok) return;

    const prepared = preparePersonalConfigImport(parsed.document, context(), 'merge');
    expect(prepared.preview.sectionChanges).toEqual([
      { section: 'uiSettings', changedCount: 6 },
      { section: 'modules', changedCount: 3 },
      { section: 'composeSchedule', changedCount: 5 },
      { section: 'searchAssist', changedCount: 13 },
      { section: 'insight', changedCount: 2 },
      { section: 'aiDisplay', changedCount: 3 },
      { section: 'shareSettings', changedCount: 2 },
      { section: 'tweetShotPrefs', changedCount: 6 },
    ]);
    expect(prepared.next?.uiSettings).toEqual(fullCtx.uiSettings);
    expect(prepared.next?.composeSchedule).toEqual(fullCtx.composeSchedule);
    expect(prepared.next?.modules).toEqual(fullCtx.modules);
    expect(prepared.next?.searchAssist).toEqual(fullCtx.searchAssist);
    expect(prepared.next?.insight).toEqual(fullCtx.insight);
    expect(prepared.next?.aiDisplay).toEqual(fullCtx.aiDisplay);
    expect(prepared.next?.shareSettings).toEqual(fullCtx.shareSettings);
    expect(prepared.next?.tweetShotPrefs).toEqual(fullCtx.tweetShotPrefs);

    // 导入旧版 v1 备份时不应生成额外分区的写入载荷
    const v1Parsed = parsePersonalConfigDocument(JSON.stringify(document()));
    expect(v1Parsed.ok).toBe(true);
    if (!v1Parsed.ok) return;
    const v1Prepared = preparePersonalConfigImport(v1Parsed.document, fullCtx, 'merge');
    expect(v1Prepared.preview.sectionChanges).toEqual([]);
    expect(v1Prepared.next?.uiSettings).toBeUndefined();
    expect(v1Prepared.next?.modules).toBeUndefined();
    expect(v1Prepared.next?.composeSchedule).toBeUndefined();
    expect(v1Prepared.next?.shareSettings).toBeUndefined();
    expect(v1Prepared.next?.tweetShotPrefs).toBeUndefined();

    // 导入含废弃 shareCardPrefs / studioSettings / modules.studio / actionThreadUnroll / actionInlineTranslate 的旧版 v2 备份时静默忽略不报错
    const legacyShareCardBackup = parsePersonalConfigDocument(
      JSON.stringify({
        ...document(),
        schemaVersion: 2,
        shareCardPrefs: { backdrop: 'grad-dusk', ratio: '3:4', hideMetrics: true },
        studioSettings: { homeSidebarCard: true, pageEnhancements: false },
        modules: {
          hot: true,
          profile: true,
          studio: false,
          write: true,
          aiCheck: true,
          filter: true,
          shareMenu: true,
        },
        uiSettings: {
          cleanUi: true,
          actionThreadUnroll: true,
          actionInlineTranslate: true,
        },
      }),
    );
    expect(legacyShareCardBackup.ok).toBe(true);
    if (legacyShareCardBackup.ok) {
      expect(legacyShareCardBackup.document.tweetShotPrefs).toBeUndefined();
      expect('shareCardPrefs' in legacyShareCardBackup.document).toBe(false);
      expect('studioSettings' in legacyShareCardBackup.document).toBe(false);
      expect(legacyShareCardBackup.document.uiSettings?.cleanUi).toBe(true);
    }

    // 旧版 v2 备份缺少后来新增的 hideMetrics 字段时按默认关闭补齐，不拒收
    const legacyUiBackup = { ...exported.uiSettings } as Record<string, unknown>;
    delete legacyUiBackup.hideMetrics;
    const legacyParsed = parsePersonalConfigDocument(
      JSON.stringify({ ...exported, uiSettings: legacyUiBackup }),
    );
    expect(legacyParsed.ok).toBe(true);
    if (legacyParsed.ok) {
      expect(legacyParsed.document.uiSettings?.hideMetrics).toBe(false);
    }

    // 非法可选字段直接拒收
    expect(
      parsePersonalConfigDocument(JSON.stringify({ ...exported, uiSettings: { cleanUi: 'yes' } })),
    ).toEqual({ ok: false, error: 'invalid_payload' });
    expect(
      parsePersonalConfigDocument(
        JSON.stringify({ ...exported, uiSettings: { hideMetrics: 'yes' } }),
      ),
    ).toEqual({ ok: false, error: 'invalid_payload' });
    expect(
      parsePersonalConfigDocument(JSON.stringify({ ...exported, modules: { hot: 1 } })),
    ).toEqual({ ok: false, error: 'invalid_payload' });
    expect(
      parsePersonalConfigDocument(
        JSON.stringify({
          ...exported,
          aiDisplay: { mode: 'bad', scope: 'all', markFollowing: false },
        }),
      ),
    ).toEqual({ ok: false, error: 'invalid_payload' });
    expect(
      parsePersonalConfigDocument(
        JSON.stringify({
          ...exported,
          shareSettings: { nativeLinkClean: 'strip', previewProvider: 'evil.com' },
        }),
      ),
    ).toEqual({ ok: false, error: 'invalid_payload' });
    expect(
      parsePersonalConfigDocument(
        JSON.stringify({
          ...exported,
          tweetShotPrefs: { frame: 'invalid-frame', cleanMode: true },
        }),
      ),
    ).toEqual({ ok: false, error: 'invalid_payload' });
    expect(
      parsePersonalConfigDocument(
        JSON.stringify({
          ...exported,
          searchAssist: { ...exported.searchAssist, sidebarChannels: 'yes' },
        }),
      ),
    ).toEqual({ ok: false, error: 'invalid_payload' });
    expect(
      parsePersonalConfigDocument(
        JSON.stringify({
          ...exported,
          searchAssist: { ...exported.searchAssist, savedChannels: 'not-an-array' },
        }),
      ),
    ).toEqual({ ok: false, error: 'invalid_payload' });
  });

  it('常驻频道备份兼容旧版 v2（缺省时不清空本机频道），并支持 merge 去重与 replace 覆盖', () => {
    const localChannel = {
      id: 'local-1',
      name: '本机频道',
      color: 'emerald' as const,
      query: {
        allWords: 'Rust',
        exactPhrase: '',
        anyWords: '',
        noneWords: '',
        hashtags: '',
        language: '',
        from: '',
        to: '',
        mention: '',
        timeRange: '7d' as const,
        since: '',
        until: '',
        minReplies: '',
        minRetweets: '',
        minLikes: '',
        content: 'any' as const,
        replies: 'any' as const,
        excludeRetweets: false,
        verifiedOnly: false,
        followsOnly: false,
        near: '',
        within: '',
        unit: 'km' as const,
        sort: 'top' as const,
        raw: '',
      },
      createdAt: 10,
      updatedAt: 10,
    };
    const sameSigBackup = {
      ...localChannel,
      id: 'backup-dup-sig',
    };
    const newBackup = {
      ...localChannel,
      id: 'backup-new',
      name: '新频道',
      query: { ...localChannel.query, allWords: 'Go' },
    };

    const current = context({
      searchAssist: {
        enabled: true,
        sidebarChannels: true,
        prefs: {
          ...localChannel.query,
          allWords: '',
          timeRange: 'any',
        },
        savedChannels: [localChannel],
      },
    });

    // 缺省 savedChannels / sidebarChannels 的旧版 v2 备份导入时不抹掉本机频道
    const legacyV2 = parsePersonalConfigDocument(
      JSON.stringify({
        ...createPersonalConfigDocument(current, '2026-11-18T00:00:00.000Z'),
        searchAssist: {
          enabled: true,
          prefs: {
            allWords: '',
            exactPhrase: '',
            anyWords: '',
            noneWords: '',
            hashtags: '',
            language: '',
            to: '',
            mention: '',
            since: '',
            until: '',
            minReplies: '',
            minRetweets: '',
            minLikes: '',
            content: 'any',
            replies: 'any',
            excludeRetweets: false,
            verifiedOnly: false,
            near: '',
            within: '',
            unit: 'km',
            sort: 'top',
            raw: '',
          },
        },
      }),
    );
    expect(legacyV2.ok).toBe(true);
    if (!legacyV2.ok) return;
    const legacyPrepared = preparePersonalConfigImport(legacyV2.document, current, 'merge');
    expect(legacyPrepared.next?.searchAssist?.savedChannels).toBeUndefined();
    expect(legacyPrepared.next?.searchAssist?.sidebarChannels).toBeUndefined();

    // merge 模式：相同查询签名的条目去重，仅追加不重复的新频道
    const backupDoc = createPersonalConfigDocument(
      context({
        searchAssist: {
          enabled: true,
          sidebarChannels: true,
          prefs: current.searchAssist!.prefs,
          savedChannels: [sameSigBackup, newBackup],
        },
      }),
      '2026-11-18T00:00:00.000Z',
    );
    const merged = preparePersonalConfigImport(backupDoc, current, 'merge');
    expect(merged.next?.searchAssist?.savedChannels?.map((c) => c.id)).toEqual([
      'local-1',
      'backup-new',
    ]);
    expect(merged.preview.sectionChanges).toEqual([{ section: 'searchAssist', changedCount: 1 }]);

    // replace 模式：完整替换为备份频道列表
    const replaced = preparePersonalConfigImport(backupDoc, current, 'replace');
    expect(replaced.next?.searchAssist?.savedChannels?.map((c) => c.id)).toEqual([
      'backup-dup-sig',
      'backup-new',
    ]);
  });

  it('支持账号备注纯显示偏好（crmSettings）导入导出，且不包含任何私密备注数据', () => {
    const exported = createPersonalConfigDocument(
      context({
        crmSettings: {
          profileCrmBar: false,
          timelineNoteChips: true,
          noteDisplayMode: 'tag_first',
        },
      }),
      '2026-11-24T00:00:00.000Z',
    );
    expect(exported.crmSettings).toEqual({
      profileCrmBar: false,
      timelineNoteChips: true,
      noteDisplayMode: 'tag_first',
    });

    const parsed = parsePersonalConfigDocument(serializePersonalConfigDocument(exported));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const prepared = preparePersonalConfigImport(
      parsed.document,
      context({
        crmSettings: {
          profileCrmBar: true,
          timelineNoteChips: true,
          noteDisplayMode: 'alias_first',
        },
      }),
      'merge',
    );
    expect(prepared.preview.sectionChanges).toEqual([{ section: 'crmSettings', changedCount: 2 }]);
    expect(prepared.next?.crmSettings).toEqual(exported.crmSettings);

    // 非法枚举值必须被拒绝
    expect(
      parsePersonalConfigDocument(
        JSON.stringify({
          ...exported,
          crmSettings: { profileCrmBar: true, timelineNoteChips: true, noteDisplayMode: 'bad' },
        }),
      ),
    ).toEqual({ ok: false, error: 'invalid_payload' });
  });

  it('uiSettings.themeMode 支持导入导出、旧备份缺省兼容并拒绝非法值', () => {
    const exported = createPersonalConfigDocument(
      context({
        uiSettings: {
          cleanUi: false,
          hideForYou: false,
          hideTrends: false,
          hideWhoToFollow: false,
          hidePromoted: false,
          hidePromoteButton: false,
          hideGrok: false,
          dimPremiumReplies: false,
          systemFont: false,
          hideMetrics: false,
          searchDefaultLatest: false,
          wideTimeline: false,
          actionMediaDownload: false,
          themeMode: 'dark',
        },
      }),
      '2026-12-18T00:00:00.000Z',
    );
    const parsed = parsePersonalConfigDocument(serializePersonalConfigDocument(exported));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.document.uiSettings?.themeMode).toBe('dark');

    const prepared = preparePersonalConfigImport(parsed.document, context(), 'merge');
    expect(prepared.preview.sectionChanges).toEqual([{ section: 'uiSettings', changedCount: 1 }]);
    expect(prepared.next?.uiSettings?.themeMode).toBe('dark');

    // 旧版 v2 备份缺少 themeMode 字段时默认回落到 system
    const legacy = parsePersonalConfigDocument(
      JSON.stringify({
        ...exported,
        uiSettings: { cleanUi: true },
      }),
    );
    expect(legacy.ok).toBe(true);
    if (legacy.ok) {
      expect(legacy.document.uiSettings?.themeMode).toBe('system');
    }

    // 非法 themeMode 值必须被拒绝
    expect(
      parsePersonalConfigDocument(
        JSON.stringify({
          ...exported,
          uiSettings: { cleanUi: false, themeMode: 'neon' },
        }),
      ),
    ).toEqual({ ok: false, error: 'invalid_payload' });
  });

  it('customFilterRules 支持导入导出、合并/替换、旧备份缺省保留本机规则及严格 schema 校验', () => {
    const localRule = {
      id: 'local-1',
      name: '本地规则',
      enabled: true,
      action: 'mark' as const,
      applyOn: 'all' as const,
      bioContains: '空投',
    };
    const incomingRule = {
      id: 'import-1',
      name: '导入规则',
      enabled: true,
      action: 'fold' as const,
      applyOn: 'replies' as const,
      maxAccountAgeDays: 30,
      countries: ['India'],
    };

    const exported = createPersonalConfigDocument(
      context({ customFilterRules: [incomingRule] }),
      '2026-12-20T00:00:00.000Z',
    );
    const parsed = parsePersonalConfigDocument(serializePersonalConfigDocument(exported));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.document.customFilterRules).toEqual([incomingRule]);

    // merge 保留本机已有并追加新规则
    const merged = preparePersonalConfigImport(
      parsed.document,
      context({ customFilterRules: [localRule] }),
      'merge',
    );
    expect(merged.preview.sectionChanges).toEqual([
      { section: 'customFilterRules', changedCount: 1 },
    ]);
    expect(merged.next?.customFilterRules).toEqual([localRule, incomingRule]);

    // replace 覆盖本机规则
    const replaced = preparePersonalConfigImport(
      parsed.document,
      context({ customFilterRules: [localRule] }),
      'replace',
    );
    expect(replaced.next?.customFilterRules).toEqual([incomingRule]);

    // 旧备份缺少 customFilterRules 字段时不得清空本机规则
    const legacyRaw = JSON.parse(serializePersonalConfigDocument(exported));
    delete legacyRaw.customFilterRules;
    const legacyParsed = parsePersonalConfigDocument(JSON.stringify(legacyRaw));
    expect(legacyParsed.ok).toBe(true);
    if (legacyParsed.ok) {
      expect(legacyParsed.document.customFilterRules).toBeUndefined();
      const legacyPrep = preparePersonalConfigImport(
        legacyParsed.document,
        context({ customFilterRules: [localRule] }),
        'replace',
      );
      expect(legacyPrep.next?.customFilterRules).toBeUndefined();
    }

    // 非法 action / 重复 ID / 非布尔 enabled / 原型污染键均拒绝
    expect(
      parsePersonalConfigDocument(
        JSON.stringify({
          ...exported,
          customFilterRules: [{ id: 'bad', name: 'x', action: 'block' }],
        }),
      ),
    ).toEqual({ ok: false, error: 'invalid_payload' });
    expect(
      parsePersonalConfigDocument(
        JSON.stringify({
          ...exported,
          customFilterRules: [incomingRule, incomingRule],
        }),
      ),
    ).toEqual({ ok: false, error: 'invalid_payload' });
    expect(
      parsePersonalConfigDocument(
        JSON.stringify({
          ...exported,
          customFilterRules: [{ ...incomingRule, enabled: 'yes' }],
        }),
      ),
    ).toEqual({ ok: false, error: 'invalid_payload' });
    const poisonedJson = JSON.stringify({ ...exported, customFilterRules: [] }).replace(
      '"customFilterRules":[]',
      '"customFilterRules":[{"id":"p","name":"p","__proto__":{"polluted":true}}]',
    );
    expect(parsePersonalConfigDocument(poisonedJson)).toEqual({
      ok: false,
      error: 'invalid_payload',
    });
  });
});
