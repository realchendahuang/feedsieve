/**
 * 自定义过滤规则 + 社区过滤包执行器的兼容薄壳：
 * 底层评估与订阅逻辑已收口至 `../detection/unified-filter-engine.ts`，
 * 保留此导出以兼容既有单元测试与外部调用方。
 */
import {
  CUSTOM_FOLD_ATTR,
  CUSTOM_MARK_ATTR,
  createUnifiedFilterController,
} from '../detection/unified-filter-engine';
import type { TweetStatsStore } from '../insight/tweet-stats';
import type { ContentState } from './page-state';

export { CUSTOM_FOLD_ATTR, CUSTOM_MARK_ATTR };

export function createCustomFilterRunner(deps: {
  state: ContentState;
  insightStore: TweetStatsStore;
  isEnabled?: () => boolean;
}) {
  const controller = createUnifiedFilterController({
    state: deps.state,
    insightStore: deps.insightStore,
    isEnabled: deps.isEnabled,
  });
  return {
    recordTweets: (tweets: Parameters<typeof controller.recordTweets>[0]) =>
      controller.recordTweets(tweets),
    start: () => controller.start(),
    scanAll: (articles?: readonly HTMLElement[]) => controller.scanSecondary(articles),
    stop: () => controller.stop(),
  };
}
