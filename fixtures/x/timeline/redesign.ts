/**
 * 2026-11-16，已登录 Chrome 的新版 X 首页 article（用户现场提供）。
 * 保留真实节点层级和定位属性；正文、昵称、handle、ID 和计数替换为合成值，
 * 去掉 SVG/media 及无关样式类。原样本没有 data-testid，也没有 time[datetime]。
 * 引用帖等变体由测试明确构造，不冒充现场采集。
 */
export const REDESIGN_TWEET_HTML = `
<article class="flex flex-col gap-1">
  <div class="flex gap-2">
    <div class="relative flex w-10 shrink-0 flex-col items-center self-stretch">
      <div class="relative z-10"><a class="x-link" href="/sample_user"><div class="x-avatar"></div></a></div>
    </div>
    <div class="flex min-w-0 flex-1 flex-col gap-3">
      <div class="flex flex-col gap-0.5">
        <div class="@container/post-actions flex items-start justify-between gap-2">
          <div class="x-middot-group max-w-full text-body font-normal text-secondary min-w-0">
            <div class="flex items-center gap-1 min-w-0">
              <span class="max-w-full min-w-0 flex shrink-0 items-center gap-1">
                <a class="x-link" href="/sample_user"><div class="font-bold">Sample Author</div></a>
                <div><span aria-label="认证账号" role="button"></span></div>
              </span>
              <span><a class="x-link" href="/sample_user"><span>@sample_user</span></a></span>
            </div>
            <span><a class="x-link" href="/sample_user/status/1800000000000000001">1小时</a></span>
          </div>
          <div class="flex shrink-0 items-center gap-1">
            <span><button data-slot="xds-button" aria-label="解释这个帖子"><span class="x-button-slot"></span></button></span>
            <button data-slot="xds-menu-trigger" aria-label="更多"><span class="x-button-slot"></span></button>
          </div>
        </div>
        <div class="max-w-full text-body font-normal text-primary whitespace-pre-wrap wrap-anywhere"><span>Sample post body.</span></div>
      </div>
      <div class="flex flex-col gap-3 empty:hidden">
        <div><div><div><div data-slot="xds-context-menu-trigger">
          <a class="x-link" aria-label="图像" data-engagement-action="media" href="/sample_user/status/1800000000000000001/photo/1"></a>
        </div></div></div></div>
      </div>
      <div aria-label="3 点赞、1 书签、440 次观看" class="flex items-center justify-between" role="group">
        <div data-engagement-action="reply"><a class="x-engagement-button" aria-label="0 条回复。回复" href="/compose/post?in_reply_to=1800000000000000001"><span class="x-engagement-pill"></span></a></div>
        <div data-engagement-action="retweet"><button data-slot="xds-menu-trigger" aria-label="0 次转帖。转帖"><span class="x-engagement-pill"></span></button></div>
        <div data-engagement-action="like"><button aria-label="3 次点赞。点赞"><span class="x-engagement-pill"><span><span><span class="x-animated-count-visual">3</span></span></span></span></button></div>
        <div><a class="x-engagement-button" aria-label="查看次数" href="/sample_user/status/1800000000000000001/analytics"><span class="x-engagement-pill"><span><span><span class="x-animated-count-visual">440</span></span></span></span></a></div>
        <div class="flex shrink-0 items-center">
          <div><span data-engagement-action="bookmark"><button aria-label="书签"><span class="x-engagement-pill"></span></button></span></div>
          <button data-engagement-action="share" data-slot="xds-menu-trigger" aria-label="分享"><span class="x-engagement-pill"></span></button>
        </div>
      </div>
    </div>
  </div>
</article>`;

/**
 * 2026-12，已登录 Chrome 的新版 x-web（TanStack Router + Relay + XDS）首页时间线条目样本。
 * 保留真实 DOM 特征并脱敏替换正文/账号/ID：
 * - 外层条目壳 `div[data-navigation-stop]`（替代旧版 `cellInnerDiv`）；
 * - 左列仅留 `div[data-post-avatar="true"]` 占位，真实 `.x-avatar` 迁入 `.x-middot-group` 内；
 * - 认证徽标改为无 `aria-label` 的 SVG Sprite `<use href="#icon-verified-premium-color">`；
 * - 嵌套引用帖使用 `data-slot="embedded-tweet-frame" > article`；
 * - 回复按钮为 `<button>`，浏览量槽位改为 `data-engagement-action="generic"`，无 `<time>` 标签。
 */
export const REDESIGN_2026_12_TWEET_HTML = `
<div data-navigation-stop="">
  <a aria-hidden="true" href="/sample_user/status/2130300000000000001"></a>
  <article class="flex flex-col gap-1">
    <div class="flex gap-2">
      <div class="relative flex w-10 shrink-0 flex-col items-center self-stretch">
        <div data-post-avatar="true"><div class="size-10"></div></div>
      </div>
      <div class="flex min-w-0 flex-1 flex-col gap-3">
        <div class="flex flex-col gap-0.5">
          <div class="@container/post flex items-start justify-between gap-2">
            <div class="x-middot-group max-w-full text-body font-normal text-secondary min-w-0">
              <div class="-ms-12 -mb-5 flex items-start gap-2" data-anchor-to-hovered-child="">
                <div>
                  <a class="x-link" href="/sample_user">
                    <div class="x-avatar"><img alt="@sample_user" src="https://pbs.twimg.com/profile_images/206/sample_normal.jpg" /></div>
                  </a>
                </div>
                <div class="flex items-center gap-1 min-w-0">
                  <span class="max-w-full min-w-0 flex shrink-0 items-center gap-1">
                    <a class="x-link" href="/sample_user"><div class="font-semibold">Sample Author</div></a>
                    <svg aria-hidden="true"><use href="#icon-verified-premium-color"></use></svg>
                  </span>
                  <span><a class="x-link" href="/sample_user"><span>@sample_user</span></a></span>
                </div>
              </div>
              <span><a class="x-link" href="/sample_user/status/2130300000000000001">2h</a></span>
            </div>
            <div class="flex shrink-0 items-center gap-1">
              <span><button type="button" data-slot="xds-button" aria-label="解释这个帖子"><span class="x-button-slot"></span></button></span>
              <button type="button" data-slot="xds-menu-trigger" aria-label="更多"><span class="x-button-slot"></span></button>
            </div>
          </div>
          <div class="max-w-full text-body font-normal text-primary whitespace-pre-wrap letterforms-chirp wrap-anywhere" dir="auto"><span>Sample 2026-12 x-web post body.</span></div>
        </div>
        <div role="link" data-slot="embedded-tweet-frame" data-navigation-stop="">
          <a aria-hidden="true" href="/quoted_user/status/2130100000000000002"></a>
          <article class="flex flex-col gap-1">
            <div class="x-middot-group max-w-full text-body font-normal text-secondary min-w-0">
              <div class="flex items-center gap-1 min-w-0">
                <a class="x-link" href="/quoted_user"><div class="font-semibold">Quoted Author</div></a>
                <span><a class="x-link" href="/quoted_user"><span>@quoted_user</span></a></span>
              </div>
              <span><a class="x-link" href="/quoted_user/status/2130100000000000002">5h</a></span>
            </div>
            <div class="max-w-full text-body font-normal text-primary whitespace-pre-wrap letterforms-chirp wrap-anywhere" dir="auto"><span>Quoted post body.</span></div>
          </article>
        </div>
        <div aria-label="3 点赞、1 书签、440 次观看" class="flex items-center justify-between" role="group">
          <div data-engagement-action="reply"><button type="button" class="x-engagement-button" aria-label="0 条回复。回复"><span class="x-engagement-pill"></span></button></div>
          <div data-engagement-action="retweet"><button type="button" data-slot="xds-menu-trigger" aria-label="0 次转帖。转帖"><span class="x-engagement-pill"></span></button></div>
          <div data-engagement-action="like"><button type="button" aria-label="3 次点赞。点赞"><span class="x-engagement-pill"><span><svg aria-hidden="true"><use href="#icon-heart"></use></svg></span><span><span class="x-animated-count-visual">3</span></span></span></button></div>
          <div data-engagement-action="generic"><button type="button" class="x-engagement-button" aria-label="440 views. View post analytics"><span class="x-engagement-pill"><span><svg aria-hidden="true"><use href="#icon-analytics"></use></svg></span><span><span class="x-animated-count-visual">440</span></span></span></button></div>
          <div class="flex shrink-0 items-center">
            <div><span data-engagement-action="bookmark"><button type="button" aria-label="书签"><span class="x-engagement-pill"></span></button></span></div>
            <button type="button" data-engagement-action="share" data-slot="xds-menu-trigger" aria-label="分享"><span class="x-engagement-pill"></span></button>
          </div>
        </div>
      </div>
    </div>
  </article>
</div>`;

/**
 * 2026-12 新版 x-web 零互动推文变体：底部互动栏省略 `role="group"`，
 * 且分享按钮可能省略 `data-engagement-action="share"`（仅留 `xds-menu-trigger` + `aria-label`）。
 */
export const REDESIGN_2026_12_ZERO_ENGAGEMENT_TWEET_HTML = `
<div data-navigation-stop="">
  <a aria-hidden="true" href="/zero_user/status/2130300000000000003"></a>
  <article class="flex flex-col gap-1">
    <div class="flex gap-2">
      <div class="relative flex w-10 shrink-0 flex-col items-center self-stretch">
        <div data-post-avatar="true"><div class="size-10"></div></div>
      </div>
      <div class="flex min-w-0 flex-1 flex-col gap-3">
        <div class="flex flex-col gap-0.5">
          <div class="@container/post flex items-start justify-between gap-2">
            <div class="x-middot-group max-w-full text-body font-normal text-secondary min-w-0">
              <div class="-ms-12 -mb-5 flex items-start gap-2" data-anchor-to-hovered-child="">
                <div>
                  <a class="x-link" href="/zero_user">
                    <div class="x-avatar"><img alt="@zero_user" src="https://pbs.twimg.com/profile_images/206/zero_normal.jpg" /></div>
                  </a>
                </div>
                <div class="flex items-center gap-1 min-w-0">
                  <span class="max-w-full min-w-0 flex shrink-0 items-center gap-1">
                    <a class="x-link" href="/zero_user"><div class="font-semibold">Zero Engagement</div></a>
                  </span>
                  <span><a class="x-link" href="/zero_user"><span>@zero_user</span></a></span>
                </div>
              </div>
              <span><a class="x-link" href="/zero_user/status/2130300000000000003">5m</a></span>
            </div>
            <div class="flex shrink-0 items-center gap-1">
              <button type="button" data-slot="xds-menu-trigger" aria-label="更多"><span class="x-button-slot"></span></button>
            </div>
          </div>
          <div class="max-w-full text-body font-normal text-primary whitespace-pre-wrap letterforms-chirp wrap-anywhere" dir="auto"><span>Zero engagement 2026-12 post without role=group.</span></div>
        </div>
        <div class="flex items-center justify-between">
          <div data-engagement-action="reply"><button type="button" class="x-engagement-button" aria-label="回复"><span class="x-engagement-pill"></span></button></div>
          <div data-engagement-action="retweet"><button type="button" data-slot="xds-menu-trigger" aria-label="转帖"><span class="x-engagement-pill"></span></button></div>
          <div data-engagement-action="like"><button type="button" aria-label="点赞"><span class="x-engagement-pill"></span></button></div>
          <div data-engagement-action="generic"><button type="button" class="x-engagement-button" aria-label="12 views. View post analytics"><span class="x-engagement-pill"><span><span class="x-animated-count-visual">12</span></span></span></button></div>
          <div class="flex shrink-0 items-center">
            <div><span data-engagement-action="bookmark"><button type="button" aria-label="书签"><span class="x-engagement-pill"></span></button></span></div>
            <button type="button" data-slot="xds-menu-trigger" aria-label="分享"><span class="x-engagement-pill"></span></button>
          </div>
        </div>
      </div>
    </div>
  </article>
</div>`;

/** 2026-12 新版 x-web 首页双 `<span>` `<button role="tab">` 标签栏（含 `.invisible` 等宽占位与 `data-active`）。 */
export const REDESIGN_2026_12_HOME_TABS_HTML = `
<div role="tablist">
  <button type="button" role="tab" id="xweb-tab-foryou" data-active="">
    <span aria-hidden="true" class="invisible">为你推荐</span>
    <span>为你推荐</span>
    <span data-tab-underline=""></span>
  </button>
  <button type="button" role="tab" id="xweb-tab-following">
    <span aria-hidden="true" class="invisible">正在关注</span>
    <span>正在关注</span>
    <span data-tab-underline=""></span>
  </button>
</div>`;

/** 2026-12 新版 x-web 个人主页双 `<span>` `<button role="tab">`（含带下拉箭头 `aria-haspopup="menu"` 的模板 Tab）。 */
export const REDESIGN_2026_12_PROFILE_TABS_HTML = `
<div role="tablist">
  <button type="button" role="tab" id="xweb-profile-posts" aria-selected="true" data-active="" data-composite-item-active="" aria-haspopup="menu" aria-expanded="false" aria-controls="xweb-posts-menu">
    <span aria-hidden="true" class="invisible"><span>帖子<svg aria-hidden="true"><use href="#icon-chevron-down"></use></svg></span></span>
    <span>帖子<svg aria-hidden="true"><use href="#icon-chevron-down"></use></svg></span>
    <span data-tab-underline=""></span>
  </button>
  <button type="button" role="tab" id="xweb-profile-replies" aria-selected="false">
    <span aria-hidden="true" class="invisible">回复</span>
    <span class="visible-label">回复</span>
    <span data-tab-underline=""></span>
  </button>
</div>`;
