import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_GRAPHQL_QUERY_FALLBACKS,
  extractGraphqlQueryMeta,
  GraphqlQueryRegistry,
  USER_BY_SCREEN_NAME_DEFAULT_FEATURES,
  USER_BY_SCREEN_NAME_DEFAULT_FIELD_TOGGLES,
  USER_BY_SCREEN_NAME_DEFAULT_QUERY_ID,
} from './graphql-registry';

describe('extractGraphqlQueryMeta', () => {
  it('从 GET URL 中提取 operationName、queryId、features 与 fieldToggles', () => {
    const features = JSON.stringify({ responsive_web_graphql_exclude_directive_enabled: true });
    const fieldToggles = JSON.stringify({ withAuxiliaryUserLabels: true });
    const url =
      `https://x.com/i/api/graphql/AbCdEf1234567890_xyz/UserByScreenName` +
      `?variables=${encodeURIComponent('{"screen_name":"alice"}')}` +
      `&features=${encodeURIComponent(features)}` +
      `&fieldToggles=${encodeURIComponent(fieldToggles)}`;

    expect(extractGraphqlQueryMeta(url, undefined, 1_700_000_000_000)).toEqual({
      operationName: 'UserByScreenName',
      queryId: 'AbCdEf1234567890_xyz',
      features,
      fieldToggles,
      capturedAt: 1_700_000_000_000,
      source: 'captured',
    });
  });

  it('兼容 api.x.com 与相对路径，以及裸 /graphql POST 请求体', () => {
    const rel = extractGraphqlQueryMeta('/i/api/graphql/NewQid_999/Bookmarks', undefined, 1000);
    expect(rel).toMatchObject({
      operationName: 'Bookmarks',
      queryId: 'NewQid_999',
      capturedAt: 1000,
    });

    const post = extractGraphqlQueryMeta(
      'https://api.x.com/graphql',
      JSON.stringify({
        queryId: 'RelayQid-1234',
        operationName: 'UserByScreenName',
        variables: { screen_name: 'bob' },
        features: { flag_a: true },
        fieldToggles: { withAuxiliaryUserLabels: false },
      }),
      2000,
    );
    expect(post).toEqual({
      operationName: 'UserByScreenName',
      queryId: 'RelayQid-1234',
      features: '{"flag_a":true}',
      fieldToggles: '{"withAuxiliaryUserLabels":false}',
      capturedAt: 2000,
      source: 'captured',
    });
  });

  it('拒绝非 X 官方域名、非 https 协议与非法路径；损坏的 features 不污染 queryId', () => {
    expect(
      extractGraphqlQueryMeta('https://evil.example.com/i/api/graphql/qid123/UserByScreenName'),
    ).toBeNull();
    expect(
      extractGraphqlQueryMeta('http://x.com/i/api/graphql/qid123/UserByScreenName'),
    ).toBeNull();
    expect(extractGraphqlQueryMeta('https://x.com/i/api/1.1/blocks/create.json')).toBeNull();

    const meta = extractGraphqlQueryMeta(
      'https://x.com/i/api/graphql/ValidQid_1/UserByScreenName?features=not-json&fieldToggles=[]',
      undefined,
      3000,
    );
    expect(meta).toEqual({
      operationName: 'UserByScreenName',
      queryId: 'ValidQid_1',
      capturedAt: 3000,
      source: 'captured',
    });

    // 2026-12 x-web api.x.com Relay 驼峰 screenName 查询与旧版 screen_name 契约不兼容，不污染缓存槽
    const relayUrl =
      'https://api.x.com/graphql/gFItwaarqCVk6mXBeVywRA/UserByScreenName' +
      `?variables=${encodeURIComponent('{"screenName":"realchendahuang","withIdentity":true}')}`;
    expect(extractGraphqlQueryMeta(relayUrl, undefined, 4000)).toBeNull();
  });
});

describe('GraphqlQueryRegistry', () => {
  it('未捕获时回退到内置默认值；动态捕获后优先返回捕获值', () => {
    let clock = 10_000;
    const registry = new GraphqlQueryRegistry({
      defaults: DEFAULT_GRAPHQL_QUERY_FALLBACKS,
      now: () => clock,
    });

    const fallback = registry.get('UserByScreenName');
    expect(fallback).toEqual({
      operationName: 'UserByScreenName',
      queryId: USER_BY_SCREEN_NAME_DEFAULT_QUERY_ID,
      features: USER_BY_SCREEN_NAME_DEFAULT_FEATURES,
      fieldToggles: USER_BY_SCREEN_NAME_DEFAULT_FIELD_TOGGLES,
      capturedAt: 0,
      source: 'fallback',
    });
    expect(registry.getCaptured('UserByScreenName')).toBeNull();

    clock = 20_000;
    const capturedFeatures = '{"fresh_flag":true}';
    registry.observeUrl(
      `https://x.com/i/api/graphql/FreshQid_2026/UserByScreenName?features=${encodeURIComponent(capturedFeatures)}`,
    );

    expect(registry.get('UserByScreenName')).toEqual({
      operationName: 'UserByScreenName',
      queryId: 'FreshQid_2026',
      features: capturedFeatures,
      capturedAt: 20_000,
      source: 'captured',
    });
    expect(registry.getCaptured('UserByScreenName')?.queryId).toBe('FreshQid_2026');
  });

  it('仅在元数据实际变化时触发 onPersist，同 queryId 缺失 features 时保留原值', () => {
    let clock = 1_000;
    const onPersist = vi.fn();
    const registry = new GraphqlQueryRegistry({
      defaults: DEFAULT_GRAPHQL_QUERY_FALLBACKS,
      onPersist,
      now: () => clock,
    });

    const urlWithFeatures =
      'https://x.com/i/api/graphql/Qid_Alpha/UserByScreenName?features=%7B%22a%22%3Atrue%7D';
    registry.observeUrl(urlWithFeatures);
    expect(onPersist).toHaveBeenCalledTimes(1);

    // 重复观测完全相同的请求不触发额外写盘
    clock = 2_000;
    registry.observeUrl(urlWithFeatures);
    expect(onPersist).toHaveBeenCalledTimes(1);

    // 同 queryId 再次出现但未携带 features 时不抹掉已有 features
    clock = 3_000;
    registry.observeUrl('https://x.com/i/api/graphql/Qid_Alpha/UserByScreenName');
    expect(onPersist).toHaveBeenCalledTimes(1);
    expect(registry.getCaptured('UserByScreenName')?.features).toBe('{"a":true}');

    // queryId 轮换后立即触发持久化
    clock = 4_000;
    registry.observeUrl(
      'https://x.com/i/api/graphql/Qid_Beta/UserByScreenName?features=%7B%22b%22%3Atrue%7D',
    );
    expect(onPersist).toHaveBeenCalledTimes(2);
    expect(onPersist.mock.calls[1]?.[0]).toMatchObject({
      UserByScreenName: {
        queryId: 'Qid_Beta',
        features: '{"b":true}',
        capturedAt: 4_000,
      },
    });
  });

  it('invalidate 支持按 queryId 精准失效，防止并发误删新捕获 ID', () => {
    const onPersist = vi.fn();
    const registry = new GraphqlQueryRegistry({
      defaults: DEFAULT_GRAPHQL_QUERY_FALLBACKS,
      onPersist,
      now: () => 5_000,
    });
    registry.register({ operationName: 'UserByScreenName', queryId: 'Qid_New' });
    expect(onPersist).toHaveBeenCalledTimes(1);

    // 尝试用旧 queryId 失效 -> 不命中
    expect(registry.invalidate('UserByScreenName', 'Qid_Old')).toBe(false);
    expect(registry.getCaptured('UserByScreenName')?.queryId).toBe('Qid_New');
    expect(onPersist).toHaveBeenCalledTimes(1);

    // 用匹配的 queryId 失效 -> 清除并回退到默认值
    expect(registry.invalidate('UserByScreenName', 'Qid_New')).toBe(true);
    expect(registry.getCaptured('UserByScreenName')).toBeNull();
    expect(registry.get('UserByScreenName')?.source).toBe('fallback');
    expect(onPersist).toHaveBeenCalledTimes(2);
  });

  it('支持 hydrate 快照恢复、过期自动回退、容量淘汰与持久化异常隔离', () => {
    let clock = 100_000;
    const registry = new GraphqlQueryRegistry({
      defaults: DEFAULT_GRAPHQL_QUERY_FALLBACKS,
      maxAgeMs: 10_000,
      maxEntries: 2,
      onPersist: () => {
        throw new Error('storage quota exceeded');
      },
      now: () => clock,
    });

    const loaded = registry.hydrate({
      UserByScreenName: {
        operationName: 'UserByScreenName',
        queryId: 'Persisted_Qid',
        features: '{"k":1}',
        capturedAt: 95_000,
      },
      ExpiredOp: {
        operationName: 'ExpiredOp',
        queryId: 'TooOld_Qid',
        capturedAt: 80_000,
      },
      BrokenOp: { queryId: 12345 },
    });
    expect(loaded).toBe(1);
    expect(registry.getCaptured('UserByScreenName')?.queryId).toBe('Persisted_Qid');

    // 写入 2 个新操作，触发 maxEntries=2 淘汰最旧条目
    clock = 101_000;
    registry.register({ operationName: 'Bookmarks', queryId: 'Bk_1' });
    clock = 102_000;
    registry.register({ operationName: 'TweetDetail', queryId: 'Td_1' });
    expect(registry.size).toBe(2);
    expect(registry.getCaptured('UserByScreenName')).toBeNull();
    expect(registry.getCaptured('Bookmarks')?.queryId).toBe('Bk_1');
    expect(registry.getCaptured('TweetDetail')?.queryId).toBe('Td_1');

    // 推进时钟超出 maxAgeMs：过期条目自动清理并回退
    clock = 120_000;
    expect(registry.getCaptured('Bookmarks')).toBeNull();
    expect(registry.snapshot()).toEqual({});
  });
});
