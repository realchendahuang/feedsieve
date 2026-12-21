// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTweetStatsStore } from '../insight/tweet-stats';
import { COMMUNITY_PACKS_STORAGE_KEY } from '../packs/pack-subscriptions';
import { CUSTOM_FILTER_RULES_KEY } from '../settings/custom-filter-rules';
import {
  createCustomFilterRunner,
  CUSTOM_FOLD_ATTR,
  CUSTOM_MARK_ATTR,
} from './custom-filter-runner';
import { createContentState } from './page-state';

let stored: Record<string, unknown>;
let storageListeners: Array<
  (changes: Record<string, { newValue?: unknown }>, area: string) => void
>;

beforeEach(() => {
  stored = {};
  storageListeners = [];
  document.body.innerHTML = '';
  document.head.innerHTML = '';
  history.replaceState(null, '', '/home');
  vi.stubGlobal('browser', {
    storage: {
      local: {
        get: vi.fn(async (key: string) => (key in stored ? { [key]: stored[key] } : {})),
        set: vi.fn(async (patch: Record<string, unknown>) => Object.assign(stored, patch)),
      },
      onChanged: {
        addListener: vi.fn(
          (cb: (changes: Record<string, { newValue?: unknown }>, area: string) => void) => {
            storageListeners.push(cb);
          },
        ),
        removeListener: vi.fn(
          (cb: (changes: Record<string, { newValue?: unknown }>, area: string) => void) => {
            storageListeners = storageListeners.filter((item) => item !== cb);
          },
        ),
      },
    },
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function buildXwebCell(handle: string, postId: string, text: string): HTMLElement {
  const cell = document.createElement('div');
  cell.setAttribute('data-navigation-stop', '');
  cell.innerHTML = `
    <article>
      <div class="x-middot-group">
        <a href="/${handle}">@${handle}</a>
        <a href="/${handle}/status/${postId}"><time datetime="2026-12-20T00:00:00.000Z">1h</time></a>
      </div>
      <div data-testid="tweetText">${text}</div>
      <div role="group"><button type="button" data-engagement-action="like">0</button></div>
    </article>
  `;
  document.body.appendChild(cell);
  return cell;
}

describe('custom-filter-runner: 2026-12 DOM, focal tweet exemption, and community packs', () => {
  it('uses timelineCell on 2026-12 x-web and exempts focal tweet from applyOn=replies rules', async () => {
    history.replaceState(null, '', '/author_op/status/1001');
    stored[CUSTOM_FILTER_RULES_KEY] = [
      {
        id: 'cr_reply_only',
        name: '折回复',
        enabled: true,
        action: 'fold',
        applyOn: 'replies',
        bioContains: 'promo',
      },
    ];

    const focalCell = buildXwebCell('author_op', '1001', 'Focal post body');
    const replyCell = buildXwebCell('spam_replier', '1002', 'Reply body');

    const state = createContentState();
    state.bioCache.set('author_op', 'official promo bio');
    state.bioCache.set('spam_replier', 'spam promo bio');

    const runner = createCustomFilterRunner({
      state,
      insightStore: createTweetStatsStore(),
      isEnabled: () => true,
    });
    runner.start();
    await new Promise((r) => setTimeout(r, 20));

    // 主帖绝不能被 applyOn=replies 规则误折叠
    expect(focalCell.hasAttribute(CUSTOM_FOLD_ATTR)).toBe(false);
    // 回复帖命中且作用在 2026-12 外层 div[data-navigation-stop] cell 而非 <article>
    expect(replyCell.getAttribute(CUSTOM_FOLD_ATTR)).toBe('1');
    expect(replyCell.querySelector('article')?.hasAttribute(CUSTOM_FOLD_ATTR)).toBe(false);

    runner.stop();
  });

  it('evaluates subscribed community filter packs live for mark/fold while exempting allowlist', async () => {
    stored[COMMUNITY_PACKS_STORAGE_KEY] = {
      version: 1,
      indexCache: null,
      subscriptions: {
        zh_promo_shield: {
          id: 'zh_promo_shield',
          kind: 'filter',
          enabled: true,
          pack: {
            schema_version: 1,
            id: 'zh_promo_shield',
            kind: 'filter',
            version: '2026.12.20.1',
            name: { zh: '引流增强包', en: 'Promo shield' },
            description: { zh: 'desc', en: 'desc' },
            category: 'traffic_impersonation',
            maintainer: { name: 'FeedSieve' },
            license: 'MIT',
            default_action: 'mark',
            rules: [
              {
                id: 'tg_bait',
                name: { zh: '电报引流', en: 'TG bait' },
                phrase: '加电报群领取',
              },
            ],
          },
          subscribedAt: 1000,
          fetchedAt: 1000,
          sourceUrl: 'https://feedsieve.win/v1/packs/zh_promo_shield.json',
        },
      },
    };

    const spamCell = buildXwebCell('shill_bot', '2001', '快来加电报群领取空投');
    const friendCell = buildXwebCell('trusted_friend', '2002', '引用一下加电报群领取的话术');

    const state = createContentState();
    state.allowCache.add('trusted_friend');

    const runner = createCustomFilterRunner({
      state,
      insightStore: createTweetStatsStore(),
      isEnabled: () => true,
    });
    runner.start();
    await new Promise((r) => setTimeout(r, 20));

    expect(spamCell.getAttribute(CUSTOM_MARK_ATTR)).toBe('pack:zh_promo_shield:tg_bait');
    expect(spamCell.querySelector('.fs-custom-rule-tag')?.textContent).toContain('引流增强包');
    // 白名单好友自动豁免
    expect(friendCell.hasAttribute(CUSTOM_MARK_ATTR)).toBe(false);
    expect(friendCell.hasAttribute(CUSTOM_FOLD_ATTR)).toBe(false);

    // 运行时将订阅包切换为 fold，storage.onChanged 实时生效
    const nextPackState = {
      ...(stored[COMMUNITY_PACKS_STORAGE_KEY] as {
        version: 1;
        indexCache: null;
        subscriptions: Record<string, Record<string, unknown>>;
      }),
      subscriptions: {
        zh_promo_shield: {
          ...(
            stored[COMMUNITY_PACKS_STORAGE_KEY] as {
              subscriptions: Record<string, Record<string, unknown>>;
            }
          ).subscriptions.zh_promo_shield,
          actionOverride: 'fold',
        },
      },
    };
    stored[COMMUNITY_PACKS_STORAGE_KEY] = nextPackState;
    for (const listener of storageListeners) {
      listener({ [COMMUNITY_PACKS_STORAGE_KEY]: { newValue: nextPackState } }, 'local');
    }

    expect(spamCell.getAttribute(CUSTOM_FOLD_ATTR)).toBe('1');
    expect(spamCell.hasAttribute(CUSTOM_MARK_ATTR)).toBe(false);

    runner.stop();
  });
});
