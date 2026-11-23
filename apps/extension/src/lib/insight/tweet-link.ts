/**
 * X 分享链接纯函数引擎（ISOLATED / MAIN world 共用，零外部依赖）：
 * - 从推文身份构建纯净或预览代理链接（含 FxEmbed `/zh` 翻译后缀）
 * - 按 ClearURLs 官方规则清洗 X 原生「复制链接」产出的追踪参数，可选改写为白名单预览域名
 */

export type SharePreviewProvider = 'off' | 'fixupx' | 'fxtwitter' | 'vxtwitter';
export type NativeLinkCleanMode = 'strip' | 'preview' | 'off';

export const SHARE_PREVIEW_PROVIDERS = ['off', 'fixupx', 'fxtwitter', 'vxtwitter'] as const;
export const NATIVE_LINK_CLEAN_MODES = ['strip', 'preview', 'off'] as const;

export const SHARE_PREVIEW_HOSTS: Record<Exclude<SharePreviewProvider, 'off'>, string> = {
  fixupx: 'fixupx.com',
  fxtwitter: 'fxtwitter.com',
  vxtwitter: 'vxtwitter.com',
};

export const ALLOWED_PREVIEW_HOSTS: ReadonlySet<string> = new Set(
  Object.values(SHARE_PREVIEW_HOSTS),
);

const X_HOSTS: ReadonlySet<string> = new Set([
  'x.com',
  'twitter.com',
  'mobile.x.com',
  'mobile.twitter.com',
]);

/** ClearURLs 官方 X/Twitter 追踪参数规则 + 新版分享 token（a=）与常见跨站点击/UTM 追踪参数。 */
const X_TRACKING_PARAM_RE =
  /^(?:a|s|t|cn|mx|si|ref_url|(?:ref_?)?src|fbclid|gclid|utm_[a-z0-9_]+)$/i;

/** 仅允许对推文状态页与 X 长文路径执行预览域名改写，不改写搜索页、主页、列表等路径。 */
const STATUS_OR_ARTICLE_PATH_RE =
  /^\/(?:[a-z0-9_]{1,20}|i\/web)\/(status(?:es)?|article)\/\d+(?:\/(?:photo|video)\/\d+)?\/?$/i;

/** ClearURLs 官方例外：重定向接口不剥离 query 参数。 */
const REDIRECT_PATH_RE = /^\/i\/redirect(?:\/|$)/i;

const VALID_HANDLE_RE = /^[a-z0-9_]{1,15}$/i;
const VALID_POST_ID_RE = /^\d{1,20}$/;

export function isSharePreviewProvider(value: unknown): value is SharePreviewProvider {
  return (
    typeof value === 'string' && (SHARE_PREVIEW_PROVIDERS as readonly string[]).includes(value)
  );
}

export function isNativeLinkCleanMode(value: unknown): value is NativeLinkCleanMode {
  return (
    typeof value === 'string' && (NATIVE_LINK_CLEAN_MODES as readonly string[]).includes(value)
  );
}

/** FxEmbed 生态（fixupx / fxtwitter）原生支持 `/article/` 与末尾 `/:lang` 翻译后缀。 */
export function supportsFxEmbedExtras(hostOrProvider: string | null | undefined): boolean {
  return (
    hostOrProvider === 'fixupx' ||
    hostOrProvider === 'fxtwitter' ||
    hostOrProvider === 'fixupx.com' ||
    hostOrProvider === 'fxtwitter.com'
  );
}

export function previewHostOf(provider: SharePreviewProvider): string | null {
  return provider === 'off' ? null : SHARE_PREVIEW_HOSTS[provider];
}

export interface TweetLinkIdentity {
  postId?: string;
  author: { handle: string };
  kind?: 'status' | 'article';
}

export interface BuildTweetUrlOptions {
  provider?: Exclude<SharePreviewProvider, 'off'>;
  translateLang?: 'zh' | 'en';
}

/** 从推文身份构建规范链接；缺少合法 handle 或 postId 时返回 null。 */
export function buildTweetUrl(
  identity: TweetLinkIdentity | null | undefined,
  options: BuildTweetUrlOptions = {},
): string | null {
  const handle = identity?.author.handle?.trim();
  const postId = identity?.postId?.trim();
  if (!handle || !postId) return null;
  if (!VALID_HANDLE_RE.test(handle) || !VALID_POST_ID_RE.test(postId)) return null;

  const kind = identity?.kind === 'article' ? 'article' : 'status';
  const provider = options.provider;
  const host =
    provider && (kind !== 'article' || supportsFxEmbedExtras(provider))
      ? SHARE_PREVIEW_HOSTS[provider]
      : 'x.com';
  const suffix =
    provider && supportsFxEmbedExtras(provider) && options.translateLang
      ? `/${options.translateLang}`
      : '';
  return `https://${host}/${handle}/${kind}/${postId}${suffix}`;
}

export interface TransformCopiedXUrlOptions {
  mode: NativeLinkCleanMode;
  previewHost?: string | null;
}

/**
 * 清洗 X 原生「复制链接」产出的单行 URL。
 * - 非单行合法 https://(mobile.)(x|twitter).com URL：100% 原样返回（绝不误伤 box.com / netflix.com 或 HTML 嵌入片段）；
 * - `/i/redirect`：按 ClearURLs 例外原样返回；
 * - 推文 / 长文路径：清空冗余 query；若 `mode === 'preview'` 且命中白名单代理域则换域；
 * - 其余 X 路径（如个人主页、`/search?q=...&f=live`）：仅剥离已知追踪参数，保留功能参数。
 */
export function transformCopiedXUrl(raw: string, options: TransformCopiedXUrlOptions): string {
  if (options.mode === 'off' || !raw) return raw;
  const trimmed = raw.trim();
  if (!trimmed || /[\s\r\n]/.test(trimmed)) return raw;

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return raw;
  }

  if (url.protocol !== 'https:' || !X_HOSTS.has(url.hostname.toLowerCase())) return raw;
  if (REDIRECT_PATH_RE.test(url.pathname)) return raw;

  let changed = false;
  const statusMatch = STATUS_OR_ARTICLE_PATH_RE.exec(url.pathname);
  if (statusMatch) {
    if (url.search !== '') {
      url.search = '';
      changed = true;
    }
  } else {
    for (const key of Array.from(url.searchParams.keys())) {
      if (X_TRACKING_PARAM_RE.test(key)) {
        url.searchParams.delete(key);
        changed = true;
      }
    }
  }

  if (
    options.mode === 'preview' &&
    statusMatch &&
    options.previewHost &&
    ALLOWED_PREVIEW_HOSTS.has(options.previewHost)
  ) {
    const isArticle = statusMatch[1]?.toLowerCase() === 'article';
    if (!isArticle || supportsFxEmbedExtras(options.previewHost)) {
      if (url.hostname !== options.previewHost) {
        url.hostname = options.previewHost;
        changed = true;
      }
    }
  }

  return changed ? url.toString() : raw;
}
