/**
 * 单帖实时数据洞察浮层：轻壳加载器与共享契约。
 *
 * 仅在用户点击推文右上角流速胶囊或数据图标时，按需加载 chunks/lazy-post-insight.js，
 * 零首屏包体积增量，不发起任何额外 X 请求。
 */
import type { AccountTier, ProfileBaseline } from '@feedsieve/metrics';
import type { UiLanguage } from '../platform/i18n';
import type { AuthorEntry, TweetInsight } from './tweet-stats';

export interface DetailReplyVip {
  handle: string;
  postId?: string;
  followers: number;
  tier: AccountTier;
}

export interface DetailReplyAudit {
  loadedReplies: number;
  spamCount: number;
  aiCount: number;
  topRepliers: DetailReplyVip[];
}

export interface PostInsightMultiple {
  value: number;
  estimated: boolean;
  medianViews?: number;
  sample?: number;
}

export interface PostInsightSnapshot {
  insight: TweetInsight;
  author?: AuthorEntry;
  multiple?: PostInsightMultiple | null;
  isSelf: boolean;
}

export interface PostInsightOpenRequest {
  postId: string;
  anchor?: Element | null;
}

export interface PostInsightDeps {
  getLanguage: () => UiLanguage;
  getSnapshot: (postId: string) => PostInsightSnapshot | null;
  getAuthor: (handle: string) => AuthorEntry | undefined;
  now?: () => number;
  /** 可选自定义复制实现（测试注入）；默认写剪贴板。 */
  copyText?: (text: string) => Promise<void>;
  /** 可选自定义数据长图复制实现（测试注入）；默认写入剪贴板 image/png 并在受限时回落下载。 */
  copyImage?: (blobPromise: Promise<Blob>, filename: string) => Promise<'copied' | 'downloaded'>;
  /** 可选自定义数据长图下载实现（测试注入）；默认触发 PNG 下载。 */
  downloadImage?: (blob: Blob, filename: string) => void;
  /** 可选主题读取（测试注入）；默认跟随 html[data-feedsieve-theme='dark']。 */
  getTheme?: () => 'light' | 'dark';
  /** 可选：滚动定位到详情页某条回复。 */
  locatePost?: (postId: string) => boolean;
}

export interface PostInsightController {
  open(request: PostInsightOpenRequest): void;
  refresh(): void;
  close(): void;
  isOpen(): boolean;
  openPostId(): string | null;
  dispose(): void;
}

export type PostInsightFactory = (deps: PostInsightDeps) => PostInsightController;

export interface KnownBaselineResult {
  baseline: ProfileBaseline;
  sample: number;
}

/** 共享按需懒加载单帖洞察浮层包装器：未点击前绝不加载重模块。 */
export function createLazyPostInsight(
  deps: PostInsightDeps & {
    loadFactory: () => PostInsightFactory | Promise<PostInsightFactory>;
  },
) {
  let controller: PostInsightController | null = null;
  let inflight: Promise<PostInsightController> | null = null;
  let disposed = false;
  let openSeq = 0;

  async function ensureController(): Promise<PostInsightController> {
    if (controller) return controller;
    if (!inflight) {
      inflight = Promise.resolve(deps.loadFactory())
        .then((factory) => {
          const created = factory({
            getLanguage: deps.getLanguage,
            getSnapshot: deps.getSnapshot,
            getAuthor: deps.getAuthor,
            ...(deps.now ? { now: deps.now } : {}),
            ...(deps.copyText ? { copyText: deps.copyText } : {}),
            ...(deps.copyImage ? { copyImage: deps.copyImage } : {}),
            ...(deps.downloadImage ? { downloadImage: deps.downloadImage } : {}),
            ...(deps.getTheme ? { getTheme: deps.getTheme } : {}),
            ...(deps.locatePost ? { locatePost: deps.locatePost } : {}),
          });
          if (disposed) {
            created.dispose();
            throw new Error('post insight disposed');
          }
          controller = created;
          return created;
        })
        .catch((error) => {
          inflight = null;
          throw error;
        });
    }
    return inflight;
  }

  async function open(request: PostInsightOpenRequest): Promise<void> {
    if (disposed) return;
    if (controller?.isOpen() && controller.openPostId() === request.postId) {
      openSeq += 1;
      controller.close();
      return;
    }
    const seq = ++openSeq;
    const panel = await ensureController();
    if (disposed || seq !== openSeq) return;
    panel.open(request);
  }

  function refresh(): void {
    if (disposed) return;
    controller?.refresh();
  }

  function close(): void {
    openSeq += 1;
    controller?.close();
  }

  function dispose(): void {
    disposed = true;
    openSeq += 1;
    controller?.dispose();
    controller = null;
    inflight = null;
  }

  return {
    open,
    refresh,
    close,
    dispose,
    isLoaded: () => controller !== null,
    isOpen: () => controller?.isOpen() ?? false,
    openPostId: () => controller?.openPostId() ?? null,
  };
}
