import { afterEach, expect, it, vi } from 'vitest';
import userOriginalsTimeline from '../../../../../fixtures/x/graphql/user-originals-timeline.json';
import { createFollowingSync } from '../community/following-sync';
import { PageScanController } from '../detection/page-scan-controller';
import { createProfileCatalog } from '../insight/profile-catalog';
import type { InsightObservation } from '../insight/shared-insight';
import { createTweetStatsStore } from '../insight/tweet-stats';
import {
  installMainWorldBridge,
  XHR_ITEMS_EVENT,
  XHR_REPLAY_EVENT,
  type MainWorldBridgeWindow,
} from '../platform/main-world-bridge';
import { createContentState } from './page-state';
import { createXhrIngest } from './xhr-ingest';

const PROFILE = 'sample_user_1';
const URL = 'https://x.com/i/api/graphql/example/UserOriginalsTimeline';

afterEach(() => {
  vi.unstubAllGlobals();
});

it('collects the first profile response when the bridge received it before the listener', async () => {
  const doc = new EventTarget();
  vi.stubGlobal('document', doc);
  vi.stubGlobal('location', { pathname: `/${PROFILE}` });
  const storage = { get: async () => ({}), set: async () => {}, remove: async () => {} };
  const now = () => Date.UTC(2026, 10, 18);
  const catalog = createProfileCatalog({ storage, now });
  const bridgeWindow: MainWorldBridgeWindow = {
    fetch: async () => Response.json(userOriginalsTimeline),
  };
  const bridge = installMainWorldBridge({ window: bridgeWindow, document: doc, now });
  const signal = new AbortController();
  const observations: InsightObservation[] = [];
  const xhr = createXhrIngest({
    state: createContentState(),
    controller: new PageScanController({
      processOne: () => {},
      flushBadges: () => {},
      noteHealth: () => {},
    }),
    followingSync: createFollowingSync(),
    resetPageDecorationsForHandles: () => {},
    insightStore: createTweetStatsStore(),
    onInsightObserved: (observation) => observations.push(observation),
    now,
  });

  try {
    const firstResponse = new Promise<void>((resolve) =>
      doc.addEventListener(XHR_ITEMS_EVENT, () => resolve(), { once: true }),
    );
    await bridgeWindow.fetch(URL);
    await firstResponse;
    expect(await catalog.get(PROFILE)).toBeNull();

    xhr.listenXhrBridge(signal.signal);
    doc.dispatchEvent(new CustomEvent(XHR_REPLAY_EVENT));
    expect(observations).toHaveLength(1);
    expect(observations[0]).toMatchObject({ profile: PROFILE, shareable: false });
    await catalog.ingest(observations);
    const entry = await catalog.get(PROFILE);
    expect(entry?.account.followers).toBe(2893);
    expect(Object.keys(entry?.posts ?? {})).toContain('1000000000000000001');
  } finally {
    signal.abort();
    bridge.detach();
    await catalog.flush();
  }
});
