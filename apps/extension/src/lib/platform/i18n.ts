import { categoryLabel as sharedCategoryLabel } from '@feedsieve/shared';

export type UiLanguage = 'zh' | 'en';

// 分类标签唯一权威源在 @feedsieve/shared；此处保留 i18n 签名与回退语义（未知分类回退原始串）。
export function categoryLabel(category: string, language: UiLanguage): string {
  return sharedCategoryLabel(category, language);
}

const LANGUAGE_KEY = 'uiLanguage';

export const UI_COPY = {
  zh: {
    brand: '福滤娃',
    brandHint: '开源的 X（Twitter）信息流净化与创作分析工具（MIT 协议）。',
    newPosts: (n: number) => `有 ${n} 条新热帖`,
    langZhOnly: '仅中文',
    hideRead: '隐藏已读',
    allFiltered: '这一批都看过了，或者不是中文',
    replyNow: '去回复',
    scopeLabel: '范围',
    scopeMine: '我刷到的',
    scopeGlobal: '全站',
    globalUpdated: (ago: string) => `全站热榜 · 更新于 ${ago}前`,
    globalUpdatedNow: '全站热榜 · 刚刚更新',
    globalEmpty: '全站热榜还没有数据',
    globalEmptyHint:
      '同一条帖子被足够多的福滤娃用户（来自不同网络）刷到、而且正在火，才会进入全站热榜。榜单每 5 分钟更新。',
    globalRefresh: '刷新全站热榜',
    globalStale: '全站热榜暂时连不上，显示的是上次的数据',
    hotRankUp: (n: number) => `比半小时前上升 ${n} 名`,
    hotRankNew: '新上榜',
    hotRankNewShort: '新',
    globalUnavailable: '全站热榜暂时不可用',
    hitContribute: '上报规则命中',
    hitContributeHint:
      '本地规则给某个账号打了黄框时，匿名报一条「哪个账号、哪条规则、正文指纹」。命中不是投票，只用来统计每条规则的误伤率（误伤多的规则会自动停用）、给已有人工票的账号作佐证、推断分类。只报官方规则，个人自定义关键词不报；不带安装 ID、Cookie 和你的 X 账号，扩展也不会为此多请求 X。',
    hotContribute: '参与全站热榜',
    hotContributeHint:
      '只上报你刷到的、正在火的公开帖子（每小时 1000 次浏览以上），默认每 15 分钟最多一次：浏览、点赞等计数，正文前 280 字，作者公开资料，用来汇总全站热榜。不带你的 X 账号和安装 ID，只带每天更换的随机编号；私信、通知、书签等页面上看到的帖子、受保护账号和你自己的帖子都不上报。扩展不会为此多请求 X，上报直接发往福滤娃服务器。打开「仅本地运行」时也会停止。',
    verified: '已认证',
    statReplies: '回复',
    statReposts: '转发',
    statLikes: '喜欢',
    statViews: '浏览',
    statBookmarks: '收藏',
    hot: '热帖',
    profileNav: '博主',
    studioNav: '创作数据',
    studioOverviewNav: '概览',
    studioContentNav: '内容',
    writeNav: '排期',
    aiNav: 'AI 号',
    filterNav: '黑名单',
    discoverNav: '发现',
    creatorNav: '创作',
    noiseNav: '屏蔽',
    muteNav: '静音词',
    discoverTabTitle: '热帖榜与博主画像',
    creatorTabTitle: '创作者数据、内容漏斗与排期',
    hotTabTitle: '正在火的帖子',
    profileTabTitle: '博主的数据画像',
    studioTabTitle: '创作者工作室数据与收益校准',
    writeTabTitle: '发帖时间与辅助',
    noiseTabTitle: '黑名单、AI 号与静音词',
    globalTabTitle: '模块开关、语言与数据',
    profileNotOnProfile: '打开一个博主的主页',
    profileNotOnProfileHint:
      '在 x.com 打开任意博主的主页，这里会显示他的爆款、规律和基线。数据来自你浏览时 X 已经加载的公开帖子；开启「仅本地运行」时仅保存在本机，不与社区同步。',
    profileEmpty: '往下滚动主页，帖子会自动收进来',
    profileEmptyHint:
      '只有你点「补全这个博主」时才会向下滚动，也不会额外请求 X：你看到的帖子才会收进来。点「在 X 搜高赞帖」可以一次收进他点赞最高的一批。',
    profileFill: '补全这个博主',
    profileFillHint:
      '一路滚到底，X 加载出下一批就继续；加载快时几乎不停。跑起来后页面右下角有「停止补全」，关掉面板也能停。同一博主 3 分钟内只补一次。',
    profileFillStop: '停止补全',
    profileFillRunning: '正在慢慢向下滚动补全…',
    profileFillDone: (n: number) => `补全了 ${n} 条`,
    profileFillEnd: '已经滚到底了',
    profileFillNone: '没有加载到更多帖子',
    profileFillStopped: '已停止补全',
    profileFillCooldown: (minutes: number) => `刚补过，${minutes} 分钟后再试`,
    profileFillNotProfile: '补全只在这个博主的主页上生效',
    profileFillFailed: '补全失败，稍后再试',
    profileFollowers: '粉丝',
    profileFollowing: '关注',
    profileRatio: '关注比',
    profileJoined: (years: number) => (years < 1 ? '注册不满 1 年' : `注册 ${years} 年`),
    profilePostsCount: '发帖',
    profileMedian: '中位浏览',
    profileOutlierRate: '爆款率',
    profileCoverage: '已收',
    profileCoverageValue: (n: number) => `${n} 条`,
    profileCoverageUnit: '条',
    profileBaselineHint: (sample: number, since: string) =>
      `基线只算原创和引用、发出满 24 小时的帖子，共 ${sample} 条；不含回复、转推和推广帖。浏览是中位数 3 倍以上的算爆款。${since} 开始收集。`,
    profileSampleLow: (n: number) => `再收 ${n} 条原创帖子就能算倍数`,
    profileSort: '排序',
    profileSortOptions: {
      multiple: '倍数',
      views: '浏览',
      likes: '点赞',
      bookmarks: '收藏',
      saveRate: '收藏率',
      recent: '最新',
    },
    profileRange: '时间范围',
    profileRangeOptions: { '30': '30 天', '90': '90 天', '365': '1 年', all: '全部' },
    profileIncludeReplies: '含回复',
    profileKind: { quote: '引用', reply: '回复', pinned: '置顶' },
    profileEstimated: '发出不满 24 小时，按预计 24 小时浏览估算',
    profileFormats: '内容形式',
    profileFormatsHint:
      '每种形式的帖子中位倍数（至少 5 条才显示）。高于 1× 说明这种形式比他平时表现好。',
    profileFormatNames: { text: '纯文字', photo: '图片', video: '视频', quote: '引用' },
    profileFormatCount: (n: number) => `${n} 条`,
    profileHeatmap: '发帖时段',
    profileHeatmapHint:
      '按你的本地时间，每格 4 小时。颜色越深，这个时段发的帖子表现越好（中位倍数）；一个格子至少 2 条才着色。',
    profileWeekdays: ['日', '一', '二', '三', '四', '五', '六'],
    profileHeatCell: (day: string, from: number, to: number, value: string, count: number) =>
      `周${day} ${from}–${to} 点 · ${value} · ${count} 条`,
    profilePatterns: '内容形式与发帖时段',
    profileSearchHighLikes: '在 X 搜高赞帖',
    profileGoogle: '用 Google 搜他的帖子',
    profileGoogleHint:
      'X 自带的搜索经常漏帖子。Google 收录了大部分公开帖子，可以按关键词和时间范围找。',
    profileGoogleKeyword: '关键词（可选）',
    profileGoogleRange: { any: '不限时间', y: '一年内', m: '一个月内', w: '一周内' },
    profileGoogleGo: '在 Google 搜',
    profileCopyAiHint:
      '把倍数最高的 20 条（不含回复）整理成 Markdown，附上分析要求，直接粘贴给 ChatGPT、Claude。',
    profileExportHint: '导出当前筛选下的全部帖子，含各项数字和倍数。',
    profileMultipleTip: (views: string, median: string, multiple: string) =>
      `浏览 ${views}，是中位浏览 ${median} 的 ${multiple.replace(/×$/u, '')} 倍`,
    profileMultipleOutlier: '3 倍以上算爆款',
    profileSearchHint: (query: string) =>
      `新开一个 X 搜索页：${query}。和你自己搜一样，搜到的帖子会自动收进来；扩展不会替你翻页。`,
    profileCopyAi: '复制 Top 20 给 AI',
    profileCopied: '已复制',
    profileShareImage: '分享洞察图',
    profileShareImageHint:
      '画一张 4:5 的主页洞察图（中位浏览、爆款率、最近三条帖子），复制到剪贴板，直接贴进聊天窗口或发 X。',
    profileImageCopied: '已复制图片',
    profileImageDownloaded: '已存为图片',
    profileExportCsv: '导出 CSV',
    profileExportMd: '导出 Markdown',
    profileExportMenu: '导出',
    profileExported: '已导出',
    profileReportTitle: (name: string, handle: string) => `# ${name} (@${handle}) 主页洞察报告`,
    profileReportExportedAt: (date: string) => `导出日期：${date}`,
    profileReportProfileSection: '账号概况',
    profileReportFormatsSection: '内容形式表现',
    profileReportPostsSection: (count: number) => `精选帖子（${count} 条）`,
    profileBoardBack: '榜单',
    profileBoardOpenX: '打开主页',
    profileBoardScopeGlobal: '全站',
    profileBoardScopeLocal: '我看过的',
    profileBoardSort: '排行维度',
    profileBoardSortOptions: {
      medianViews: '中位浏览',
      breakout: '破圈',
      outlierRate: '爆款率',
      saveRate: '收藏率',
      followers: '粉丝',
      recent: '最近看过',
    },
    profileBoardHintGlobal:
      '基于社区众包近 30 天成熟原帖（≥ 10 条）每 2 小时预计算，自动剔除黑名单、举报嫌疑、AI 号、异常互关及低互动/擦边账号。点任意博主可直接在侧边栏查看画像并导出。',
    profileBoardHintLocal:
      '你在这台设备上打开过的博主主页（按本地帖子库计算，不上传）。点任意博主可直接回看并导出。',
    profileBoardSearch: '搜昵称或 @handle…',
    profileBoardUnavailable: '全站博主榜暂时不可用',
    profileBoardUnavailableHint:
      '暂时连不上服务器或榜单尚未生成，稍后可点重试；也可以先切到「我看过的」查看本机记录。',
    profileBoardRetry: '重试',
    profileBoardLocalOnly: '已开启「仅本地运行」，不拉取全站榜',
    profileBoardLocalOnlyHint:
      '在设置 › 数据与隐私关闭「仅本地运行」后可拉取全站榜；当前可切到「我看过的」离线查看本机记录。',
    profileBoardMetricMedian: (v: string) => `中位 ${v}`,
    profileBoardMetricBreakout: (v: string) => `破圈 ${v}`,
    profileBoardMetricOutlier: (v: string) => `爆款 ${v}`,
    profileBoardMetricSave: (v: string) => `收藏 ${v}`,
    profileBoardMetricSample: (n: number) => `${n} 条`,
    profileBoardInspect: (handle: string) => `查看 @${handle} 洞察`,
    profileBoardRemoteUnavailable: '暂未拉取到该博主数据',
    profileActionFailed: '操作失败，请重试',
    profileOpenPost: '打开帖子',
    profileAiHeader: (handle: string) => `# @${handle} 的爆款帖（按相对他自己中位数的倍数排序）`,
    profileAiMeta: (median: string, sample: number, date: string) =>
      `中位浏览 ${median}，基线样本 ${sample} 条。数据来自 FeedSieve 在本机收集的帖子，截至 ${date}。`,
    profileAiAsk:
      '请分析这些帖子：开头的钩子怎么写、结构和节奏、选题有什么共性；最后总结 3–5 个可以直接套用的模板。',
    profileAiItem: (rank: number, multiple: string, views: string, likes: string, saves: string) =>
      `## ${rank}. ${multiple} · 浏览 ${views} · 点赞 ${likes} · 收藏 ${saves}`,
    profileClear: '清空主页数据',
    profileClearHint: '删除本机为博主主页收集的帖子（不影响热帖和名单）。',
    profileCleared: '已清空',
    profileClearAction: (n: number) => (n > 0 ? `清空（${n} 个博主）` : '清空'),
    profileClearConfirm: '再点一次确认',
    home: '清理',
    briefSeen: '帖子',
    briefHot: '正在升温',
    briefMedian: '中位流速',
    viewsCount: (n: string) => `${n} 浏览`,
    opportunityRemaining: (views: string) => `+${views} 浏览`,
    opportunityHoursLeft: (hours: number) => `剩 ${hours} 小时`,
    opportunityCompetition: (replies: number) => `${replies} 条回复`,
    pageMarked: '本页标黄',
    pageClean: '本页没有标黄的账号',
    cleanNotOnX: '当前不在 x.com 页面',
    cleanNotOnXHint: '切到 x.com 后，页面里被标黄的可疑账号会自动汇总到这里。',
    cleanOpenX: '打开 X',
    cleanRefresh: '刷新',
    cleanAdjustRules: '调整规则',
    cleanViewBlocked: '已屏蔽记录',
    cleanAllDismissedHint: '移除只影响本次清理清单，不会拉黑或加入白名单。',
    contributionStats: (reports: number, adopted: number, rescues: number) =>
      `已上报 ${reports} · 采纳 ${adopted} · 抢救 ${rescues}`,
    contributionStatsHint:
      '你的拉黑与误标纠错已匿名参与社区共建，每 10 分钟刷新一次；开启「仅本地运行」后不再请求。',
    filterModuleDisabled: '过滤模块已关闭',
    selectForBlock: '加入本次拉黑',
    blockCount: (count: number) => `拉黑 ${count} 个`,
    excludeItem: '移除',
    excludeItemHint: '从本次清单移除，不拉黑也不加白名单',
    communityBlocklist: '社区黑名单',
    communityRemaining: (count: number) => `${count} 个未拉黑`,
    blockAll: '全部拉黑',
    confirmBlockAll: (count: number) => `再点一次：拉黑 ${count} 个`,
    queueProgress: (done: number, total: number) => `进度 ${done} / ${total}`,
    keywordSummary: (custom: number, packs: number) => `${custom} 个自定义 · ${packs} 组词库`,
    groupFilter: '过滤',
    groupDisplay: '显示',
    groupData: '数据与隐私',
    followingTab: '关注保护',
    followingProtected: '已保护的关注',
    followingProtectHint: '你关注的账号永远不会被标黄或拉黑。关注了新的人以后，重新同步一次。',
    followingLastSync: '上次同步',
    dailyBudget: '每日拉黑额度',
    manualSync: '社区数据',
    manualSyncAction: '立即同步',
    manageBlocked: '拉黑记录',
    falsePositiveList: '白名单',
    insightBadgesHint:
      '帖子右上角显示流速或数据图标，点击可原地展开单帖实时数据浮层（含 6 项精确计数、引用/转发直达、比率与权重结构）；作者名旁显示量级图标和粉丝数。只用页面已加载数据，不上传。',
    timelineViews: '时间线曝光量',
    timelineViewsHint:
      '当 X 隐藏时间线浏览量时，在底部动作栏原位补回曝光数；按体量（1万蓝 / 5万赤陶 / 50万赤陶胶囊）与破圈自动着色，悬停看速览，点击展开单帖洞察。静心模式开启时自动隐藏。',
    profileLine: '主页人气行',
    profileLineHint:
      '在 X 主页资料卡下显示一行人气数据：量级、粉丝、关注比、中位浏览、爆款率和已收条数；点这一行打开主页洞察。',
    profileLineEnabled: '已开启主页人气行',
    crmProfileBar: '主页关系与备注条',
    crmProfileBarHint:
      '在 X 博主主页资料卡下方显示「+ 记备注 / 历史对话」入口。历史对话直接跳转 X 原生搜索，零风控；备注仅保存在本机，绝不上传。',
    crmTimelineChips: '时间线已备注标签',
    crmTimelineChipsHint:
      '仅在已有备注的账号推文旁显示轻量彩色备注胶囊；未备注账号不注入任何节点。点击胶囊可原地编辑。',
    crmDisplayMode: '时间线标签优先显示',
    crmDisplayModeHint:
      '在时间线已备注胶囊中，优先显示微信式短备注名，或优先显示彩色标签名；窄卡片会自动收为彩色小圆点。',
    crmDisplayModes: { alias_first: '备注名', tag_first: '标签' },
    crmAddNote: '+ 记备注',
    crmEditNote: '编辑备注',
    crmConversations: '历史对话',
    crmConversationsCount: (n: number) => `对话 ${n} 次`,
    crmConversationsMentions: '含 @ 提及',
    crmConversationsHint:
      '跳转 X 原生最新搜索查看我和 TA 的来往回复（不额外请求接口）；结果页内容会自动沉淀进本机互动记忆。',
    crmInteractionCounts: (me: number, them: number) => `我回 TA ${me} · TA 回我 ${them}`,
    crmInteractionDirMe: '我',
    crmInteractionDirThem: 'TA',
    crmSelfUnknown: '请先在 X 登录并浏览任意页面以识别当前账号',
    crmWas: (handles: string[]) => `曾用 ${handles.map((h) => `@${h}`).join('、')}`,
    crmAliasLabel: '备注名',
    crmAliasPlaceholder: '短备注，如：王总·出海',
    crmTagsLabel: '标签',
    crmNewTagPlaceholder: '新标签名',
    crmAddTag: '添加',
    crmMetFromLabel: '认识来源',
    crmMetFromPlaceholder: '从哪关注的 / 怎么认识的',
    crmMetFromLink: '来源链接',
    crmClearLink: '清除',
    crmNoteLabel: '备注正文',
    crmNotePlaceholder: '仅保存在本机，绝不上传（⌘/Ctrl + Enter 保存）',
    crmSave: '保存',
    crmDelete: '删除',
    crmConfirmDelete: '确认删除',
    crmNoteSaved: '备注已保存',
    crmNoteDeleted: '备注已删除',
    crmAllNotes: '全部备注',
    crmNotesCount: (n: number) => `${n} 人`,
    crmSearchNotesPlaceholder: '搜备注名、@用户名、标签、来源…',
    crmAllTags: '全部',
    crmNoNotes: '还没有账号备注',
    crmNoMatchNotes: '没有匹配的备注',
    crmOpenProfile: '打开主页',
    crmBackupTitle: '私密账号备注',
    crmBackupHint:
      '账号备注与标签属于私密关系数据，与个人配置严格分离，仅存本机绝不上传。支持导出为 JSON（可迁移导入）、CSV 或 Obsidian Markdown。',
    crmBackupMeta: (count: number) => `已记 ${count} 人`,
    crmBackupStale: (days: number) => `已 ${days} 天未备份`,
    crmBackupNever: '建议备份',
    crmExportJson: 'JSON',
    crmExportCsv: 'CSV',
    crmExportMd: 'MD',
    crmImportJson: '导入',
    crmExported: '备注已导出',
    crmExportFailed: '导出失败',
    crmImportReadFailed: '无法读取备注文件',
    crmImportInvalid: '这不是可导入的福滤娃备注备份',
    crmImportUnsupportedVersion: '该备注备份版本暂不支持',
    crmImportTooLarge: '备注备份不能超过 10 MB',
    crmImportPreviewTitle: '备注导入预览',
    crmImportMergeLine: (backup: number, added: number, updated: number, tags: number) =>
      `合并：备份 ${backup} 人（新增 ${added}，更新 ${updated}，新增标签 ${tags}）`,
    crmImportReplaceLine: (result: number, removed: number) =>
      `替换：保留备份 ${result} 人，移除本机独有 ${removed} 人`,
    crmImportDone: (count: number) => `已导入 ${count} 条备注`,
    crmImportApplyFailed: '备注导入失败，请重试',
    crmInteractionClear: '本地互动记忆',
    crmInteractionClearHint:
      '仅本机被动记录「我 ↔ TA」回复次数与最近 5 条摘录，按登录账号隔离，绝不上传。清空不影响私密备注。',
    crmInteractionClearAction: '清空',
    crmInteractionClearConfirm: '确认清空',
    crmInteractionCleared: '已清空本地互动记忆',
    searchAssist: '搜索框高级搜索',
    searchAssistHint:
      '默认开启。在 X 搜索框右侧加一个入口，点开是完整的高级搜索弹窗：搜索词、博主、时间、互动、筛选、位置都能单独填，也能直接写 X 运算符，并支持将常用条件保存为常驻频道或转到 Google 搜索。不想用时在这里关闭，页面上就不再出现。',
    searchSidebarChannels: '右侧栏常驻频道',
    searchSidebarChannelsHint:
      '默认开启。当你保存了至少 1 个常驻频道后，在 X 右侧栏顶部显示一键切换卡片；关闭后只在高级搜索弹窗顶部展示。',
    insight: '洞察',
    briefTitle: '最近刷到',
    briefEmpty: '刷一会儿 x.com，正在火的帖子会出现在这里',
    hotPosts: '热帖',
    hotPostsHint:
      '最近 2 小时你在所有 X 标签页刷到、流速达到每小时 1000 浏览的帖子，没那么热的不收；刷到的帖子普遍冷清时门槛自动调低，最低每小时 300。「热度」按流速、破圈和发布时间综合排序。数据只在浏览器内存里，关闭浏览器即清空，不上传；扩展也不会为此额外请求 X。键盘：j / k 上下切换，Enter 打开，r 回复，x 不看这条。',
    hotEmpty: '还没有热帖',
    hotEmptySeen: (n: number) => `刷到 ${n} 条，暂时没有在火的`,
    hotSeenAgo: (ago: string) => (ago === '刚刚' ? '刚刷到' : `${ago}前刷到`),
    hotPostedAgo: (ago: string) => (ago === '刚刚' ? '刚发布' : `发布于 ${ago}前`),
    hotToastLocated: '已在页面上定位',
    hotToastOpened: '已在后台打开',
    hotDismiss: '不看这条',
    hotRestore: '恢复',
    hotToastDismissed: '已隐藏这条',
    hotMuteAuthor: (handle: string) => `不看 @${handle}`,
    hotToastMuted: (handle: string) => `已不看 @${handle}`,
    hotUndo: '撤销',
    hotHiddenChip: '已隐藏',
    hotMoreFromAuthor: (n: number, handle: string) => `还有 ${n} 条 @${handle} 的热帖`,
    hotCollapseAuthor: '收起',
    hotNewArrived: (n: number) => `新增 ${n} 条热帖`,
    hotEmptyHint:
      '热帖来自你正常浏览 X 时页面已经加载的数据。打开 x.com 刷一会儿，这里会自动更新，不用手动刷新。',
    hotSort: '排序',
    hotSortOptions: {
      heat: '热度',
      day: '24 小时',
      opportunity: '回复机会',
      followers: '粉丝数',
      bookmarks: '收藏数',
      recent: '最近刷到',
    },
    hotRecentHint:
      '按帖子第一次出现在你屏幕上的时间排，刚滑到的在最上面；同样只收流速达到每小时 1000 浏览的帖子。X 预加载但你还没滑到的不算，滑过之后又翻回来看的也不会重新排到上面。',
    hotOpportunityHint:
      '帮你挑现在去回复最划算的帖子：按「热度窗口内预计还能新增的浏览 ÷ 已有回复数」排序。发帖超过 24 小时的不列入。估算值，仅供参考。',
    hotOpenPost: '打开帖子',
    hotSortRising: '飙升',
    hotRisingHint:
      '全站福滤娃用户最近刷到、正在火的帖子，按最近半小时到一小时的涨速、破圈倍数和发布时间排；发布超过 24 小时的不收。在榜满 6 小时开始降权，满 12 小时下榜；同一作者最多占 2 个名次。数字前的「↑」是比半小时前上升的名次。黄推话术、X 标记的敏感内容和社区黑名单作者不上榜。',
    hotDayHint:
      '24 小时内发布、最近 3 小时还有人刷到的帖子，按浏览数排；同一作者最多占 2 个名次。适合回看今天错过的热帖。',
    insightBadges: '流速与量级',
    keywords: '关键词',
    primaryNavigation: '主要导航',
    secondaryNavigation: '子视图',
    hotFilter: '筛选',
    language: '语言',
    languageSetting: '界面语言',
    aboutLinks: '语言与关于',
    githubLink: 'GitHub',
    officialSiteLink: '官网',
    siteBlacklist: '官网黑名单公示',
    siteWhitelist: '官网推荐白名单',
    siteKeywords: '官网词库',
    blocked: '拉黑',
    share: '分享到 X',
    pageCleanHint: '未识别出待处理账号，通常是页面清单尚未刷新',
    processing: '处理中…',
    selectAll: '全选',
    deselectAll: '全不选',
    allDismissed: '已全部移除',
    openSidePanel: '切换侧边栏',
    sidePanelOpenFailed: '侧边栏打开失败',
    noPostContent: '未抓取到正文',
    refreshPage: '刷新当前页面清单',
    noBlocked: '还没有拉黑记录',
    blockedTweet: '看帖子',
    missedAccount: '漏网账号',
    missedAccountHint: '输入 @用户名或粘贴 X 个人主页链接',
    markSpamAndBlock: '拉黑',
    manualReason: '原因',
    manualReasonPlaceholder: '选择原因',
    manualOnly: '仅拉黑（不参与社区）',
    invalidHandle: '请输入有效的 X 用户名或个人主页链接',
    manualBlocked: (handle: string) => `已拉黑 @${handle}`,
    manualBlockHint: '没识别到？可在帖子右下角点「拉黑」手动处理',
    queueRunning: '进行中',
    queuePaused: '已暂停',
    queueCompleted: '已完成',
    queueCancelled: '已取消',
    safetyQuota: (used: number, limit: number) => `今日已用 ${used}/${limit}`,
    queuePausedQuota: (limit: number) =>
      `今日额度已用完（${limit}/24 小时）。仍要继续可以，但被 X 临时限制的风险会变高。`,
    queuePausedRateLimit: '短时间请求过多，已暂停。等 15 分钟后再继续。',
    pause: '暂停',
    resume: '继续',
    resumeAnyway: '仍要继续',
    cancel: '取消',
    syncFollowing: '同步关注列表',
    resyncFollowing: '重新同步关注列表',
    syncFollowingWorking: (count: number) => `正在同步，已读取 ${count} 个`,
    syncFollowingInterrupted: '上次同步已中断，旧保护仍然有效',
    keywordRules: '关键词规则',
    keywordRulesHint: '命中会标黄，是否拉黑由你决定。',
    keywordPlaceholder: '添加你想标记的词或短语',
    addKeyword: '添加',
    myKeywords: '我的关键词',
    noCustomKeywords: '还没有自定义关键词',
    officialKeywords: '官方预置词库',
    subscribeKeywordPack: '订阅此词库',
    unsubscribeKeywordPack: '退订此词库',
    syncKeywordPacks: '同步词库',
    keywordPacksSynced: (version?: string) => (version ? `词库已更新至 v${version}` : '词库已同步'),
    removeKeyword: '移除',
    keywordAdded: '已添加关键词，X 页面会立即重新标注',
    keywordInvalid: '关键词不能为空且不能超过 80 个字符',
    keywordLimit: '最多可添加 80 个自定义关键词',
    contributeKeyword: '贡献给官方词库',
    keywordContributed: '已匿名提交，维护者审阅后会纳入词库',
    personalConfig: '备份与迁移',
    personalConfigHint:
      '备份个人关键词、模块开关、界面净化、发帖节奏与显示偏好；不会上传，不包含账号、黑白名单、关注列表、文章备份或 X 登录信息。',
    exportPersonalConfig: '导出',
    importPersonalConfig: '导入',
    personalConfigExported: '个人配置已下载',
    personalConfigExportFailed: '导出失败',
    personalConfigReadFailed: '无法读取这个配置文件',
    personalConfigInvalid: '这不是可导入的福滤娃个人配置',
    personalConfigUnsupportedVersion: '该配置文件版本暂不支持',
    personalConfigFileTooLarge: '配置文件不能超过 256 KB',
    personalConfigPreview: '导入预览',
    personalConfigCustomPreview: (
      backup: number,
      result: number,
      added: number,
      existing: number,
    ) => `自定义关键词：备份 ${backup} 条，导入后 ${result} 条（新增 ${added}，已有 ${existing}）`,
    personalConfigReplaceCustomPreview: (result: number, removed: number) =>
      `自定义关键词：保留备份中的 ${result} 条，移除本机独有 ${removed} 条`,
    personalConfigCategories: (count: number) => `词库分类设置将更新 ${count} 项`,
    personalConfigRules: (count: number) => `单条官方规则将更新 ${count} 项`,
    personalConfigPreferences: (count: number) => `显示偏好将更新 ${count} 项`,
    personalConfigSection: (
      section:
        | 'uiSettings'
        | 'composeSchedule'
        | 'modules'
        | 'searchAssist'
        | 'insight'
        | 'crmSettings'
        | 'aiDisplay'
        | 'shareSettings'
        | 'tweetShotPrefs'
        | 'customFilterRules'
        | 'studioSettings'
        | 'blockSafetyBudget'
        | 'communityPackSubscriptions',
      count: number,
    ) => {
      switch (section) {
        case 'uiSettings':
          return `界面净化（${count} 项）`;
        case 'composeSchedule':
          return `发帖节奏与编辑器偏好（${count} 项）`;
        case 'modules':
          return `模块总开关（${count} 项）`;
        case 'searchAssist':
          return `高级搜索与常驻频道（${count} 项）`;
        case 'insight':
          return `主页显示开关（${count} 项）`;
        case 'crmSettings':
          return `账号备注显示偏好（${count} 项）`;
        case 'aiDisplay':
          return `AI 味显示偏好（${count} 项）`;
        case 'shareSettings':
          return `分享链接偏好（${count} 项）`;
        case 'tweetShotPrefs':
          return `推文截图偏好（${count} 项）`;
        case 'customFilterRules':
          return `自定义过滤规则（${count} 条）`;
        case 'studioSettings':
          return `创作者工作室偏好（${count} 项）`;
        case 'blockSafetyBudget':
          return `每日拉黑额度（${count} 项）`;
        case 'communityPackSubscriptions':
          return `社区过滤包订阅（${count} 项）`;
      }
    },
    personalConfigIgnored: (categories: number, rules: number) =>
      `已忽略当前词库不存在的项目：分类 ${categories} 个，规则 ${rules} 条`,
    personalConfigNoChanges: '备份与当前设置相同',
    personalConfigOn: '开启',
    personalConfigOff: '关闭',
    personalConfigMore: (count: number) => `另 ${count} 项`,
    personalConfigMerge: '合并导入',
    personalConfigReplace: '替换导入',
    personalConfigCancel: '取消',
    personalConfigMergeLimit: (count: number) =>
      `合并后会有 ${count} 条关键词，超过 80 条上限；可改用替换导入。`,
    personalConfigImported: '个人配置已导入；仅本地设置已更新',
    personalConfigApplyFailed: '导入未完整完成，请检查本机设置后重试',
    undo: '撤销',
    undoAll: '全部撤销',
    settings: '设置',
    globalNav: '设置',
    goBack: '返回',
    settingsGroupBase: '基础',
    settingsGroupDiscover: '发现与创作',
    settingsGroupShield: '屏蔽与净化',
    settingsGroupSystem: '系统',
    settingsNavProfile: '博主与备注',
    settingsNavWrite: '发帖与排期',
    settingsNavFilter: '过滤与净化',
    settingsNavAi: 'AI 号检测',
    settingsNavLists: '名单管理',
    settingsNavBridge: '本地书签与 Agent 桥',
    settingsStateOn: '开',
    settingsStateOff: '已关闭',
    settingsStateLocal: '仅本地',
    settingsStateCloud: '云同步',
    settingsWindowsShort: (n: number) => `${n} 时段`,
    settingsKeywordsShort: (custom: number, packs: number) => `${custom} 词 · ${packs} 包`,
    settingsShareSection: '分享与链接',
    settingsSearchSection: '搜索增强',
    settingsPrivacySection: '隐私与社区',
    settingsLocalCacheSection: '本地缓存',
    settingsBackupSection: '配置与备份',
    settingsNotesBackupSection: '备注与文章',
    settingsArticleBackupsSection: '文章备份',
    settingsDisplaySection: '页面展示',
    settingsComposeAssistSection: '写作辅助',
    settingsAiDisplaySection: '识别与显示',
    groupModules: '功能',
    moduleSwitches: '模块开关',
    moduleSettingsGroup: '模块设置',
    currentPageSettings: (title: string) => `当前页 · ${title}`,
    moduleSwitchesHint:
      '关掉后对应 tab 消失，页面上的功能和注入一起停用；本地数据保留，重新打开即恢复。',
    moduleHotHint: '页面上的流速/量级标注、单帖实时数据浮层、热帖采集和已读记录。',
    moduleProfileHint: '资料卡下的人气行、账号备注与历史对话，以及主页帖子库采集与补全。',
    moduleStudioHint: '创作者工作室后台分析、收益校准、原位工具条与可选首页速览。',
    moduleWriteHint: '发帖框排期、发帖节奏和文章编辑增强。',
    moduleAiModuleHint: '评论区里的 AI 标签、折叠条，以及回复旁的检测按钮。',
    moduleFilterHint: '自动标黄、界面净化、过滤规则与名单。',
    moduleAi: 'AI 标注',
    moduleAiHint:
      '评论区里的 AI 标签、折叠条，以及回复旁的检测按钮。关闭后 X 页面上不再出现；弹窗「AI 号」页仍可手动检测。',
    moduleClean: '界面净化',
    moduleCleanHint:
      '隐藏「为你推荐」、趋势、推荐关注、付费推广、帖子上的「推广」按钮、Grok 与全站数字（静心模式），并把字体换成中文更清楚的系统字体。总开关和下面的细项默认全部关闭，打开总开关后还要按需勾选；只改外观，不动内容。',
    cleanForYou: '隐藏「为你推荐」',
    cleanForYouHint: '隐藏首页的「为你推荐」标签页，并停在「正在关注」。',
    cleanSearchLatest: '搜索默认「最新」',
    cleanSearchLatestHint: '进入搜索结果页时自动切到按时间倒序的「最新」标签。',
    cleanWideTimeline: '宽屏专注模式',
    cleanWideTimelineHint: '收起右侧栏并将主时间线放宽居中。',
    cleanTrends: '隐藏趋势',
    cleanTrendsHint: '隐藏右侧栏的趋势、热门话题模块。',
    cleanWhoToFollow: '隐藏推荐关注',
    cleanWhoToFollowHint: '隐藏右侧栏的「推荐关注」模块。',
    cleanPromoted: '隐藏付费推广',
    cleanPromotedHint: '隐藏时间线里标着「广告 / 推广」的帖子。',
    cleanPromoteButton: '隐藏「推广」按钮',
    cleanPromoteButtonHint: '隐藏帖子右上角给作者本人看的「推广」按钮。',
    cleanGrok: '隐藏 Grok',
    cleanGrokHint: '隐藏左侧导航、右下角入口和帖子上（含底部动作栏）的 Grok 按钮。',
    cleanPremiumReplies: '淡化纯回复位蓝标',
    cleanPremiumRepliesHint:
      '评论区里蓝标作者、正文很短的回复降低不透明度，减少「只为回复位买蓝 V」的干扰。',
    cleanMetrics: '隐藏全站数字（静心模式）',
    cleanMetricsHint:
      '隐藏 X 的浏览量、点赞/转发/回复数、粉丝数、通知红点，以及福滤娃的流速与量级标签；水军标黄、AI 味检测与拉黑等功能照常保留。',
    cleanFont: '系统字体',
    cleanFontHint: 'X 的 Chirp / XVF 字体不含中文字形，开启后中文改用 PingFang SC 等系统字体。',
    postActionsTitle: '分享菜单扩展',
    actionMediaDownload: '下载媒体',
    actionMediaDownloadHint: '默认关闭；开启后仅在推文自身含图/视频时出现在分享菜单（不占底栏）。',
    actionThreadUnroll: '展开串推阅读 / Markdown',
    actionThreadUnrollHint:
      '默认关闭；开启后仅在详情页且同作者 ≥2 条串推时出现在分享菜单（不占底栏）。',
    actionInlineTranslate: '端侧翻译',
    actionInlineTranslateHint:
      '默认关闭；开启后仅对外语帖子出现在分享菜单，调用 Chrome 138+ Translator API（不占底栏）。',
    moduleCompose: '发帖辅助',
    moduleComposeHint: '发帖框排期、发帖节奏和文章编辑增强。',
    cadence: '发帖节奏',
    cadenceHint: '集中在哪些天、哪些时段发，每小时最多几条，分钟随机与最多提前多久。',
    cadenceMeta: (n: number) => `${n} 个时段`,
    composeHelper: '安排表快捷时间',
    composeHelperHint:
      '只在 X 的「安排表」顶部出现：下一条空档、+1 小时、+3 小时、明天此时、同上一条、±15 分钟。不改发帖框本身。',
    articleHelper: '文章编辑增强',
    articleHelperHint:
      '在 X 文章编辑器里粘贴 Markdown 自动排版（标题、列表、引用、加粗、链接、代码块），开头的 # 标题自动填进文章标题；右下角显示字数、阅读时长和大纲，可导入 .md 文件。⌘⇧V 粘贴原文。',
    moduleShare: '分享菜单',
    moduleShareHint:
      '自动净化 X 原生「复制链接」的追踪参数，并在分享菜单加「复制预览链接」「复制为 Markdown」「推文截图」「复制帖子与评论」。',
    shareNativeClean: '原生复制链接',
    shareNativeCleanHint:
      '点击 X 原生「复制链接」时自动去掉 ?s=、&t= 等追踪参数，或直接转为下方所选的预览域名；只在点击瞬间处理，不影响页面内其他复制。',
    shareNativeModes: { strip: '去追踪', preview: '转预览', off: '不处理' },
    sharePreviewLink: '预览链接',
    sharePreviewOff: '关',
    sharePreviewLinkHint:
      '选择聊天预览代理域名（fixupx / fxtwitter / vxtwitter），适合在 Discord、Telegram 展图播视频；使用 fixupx 或 fxtwitter 时按住 Alt/Option 点击可追加 /zh 生成中文翻译卡片。只写文本到剪贴板，不向代理站发请求。',
    hotSettings: '热帖设置',
    profileSettings: '博主设置',
    studioSettings: '创作数据设置',
    studioPageEnhance: '后台页原位增强',
    studioPageEnhanceHint:
      '在 X 数据分析内容页顶部显示 15 项指标导出条、在视频页修复 Untitled 标题、在收益页叠加个人 RPM 校准条。',
    studioSidebarCard: '首页右侧栏创作速览',
    studioSidebarCardHint:
      '默认关闭。开启后在 X 首页右侧栏展示极简 3 行速览卡（本期预估或冲刺进度、近 14 天净涨粉与蓝V占比）。',
    studioClear: '清空本机创作数据',
    studioClearAction: '清空',
    studioClearHint:
      '删除本机保存的创作者工作室快照（日线曝光、内容 15 项指标、受众、视频与收益记录）；绝不影响 X 账号本身。',
    studioCleared: '已清空本机创作数据',
    writeSettings: '排期设置',
    aiSettings: 'AI 号设置',
    filterSettings: '黑名单设置',
    filterRules: '过滤规则',
    autoMark: '自动标黄',
    autoMarkHint: '在评论区、时间线和通知里给可疑账号标黄框，写清命中原因。',
    general: '通用',
    about: '关于',
    weekly: '小筛子周刊',
    versionLabel: '版本',
    /* 和官网页同一句话：识别灵敏度三档（清爽 / 标准 / 大扫除） */
    strength: '识别灵敏度',
    autoContribute: '名单上传',
    localOnly: '仅本地运行',
    localOnlyHint:
      '开启后只在本机识别和拉黑。关闭时，你确认拉黑的账号会上传账号名、判断依据与其公开发布的帖子/简介，用于防垃圾与纠错。',
    allowlistEmpty: '还没有白名单账号',
    recommendListTitle: '推荐白名单',
    recommendListEmpty: '暂无',
    allowlistAddLabel: '添加白名单',
    allowlistPlaceholder: '输入 @用户名或粘贴 X 个人主页链接',
    allowlistAdd: '添加',
    allowlistAdded: (handle: string) => `已加入白名单 @${handle}`,
    removeAllowlist: '移出白名单并恢复标注',
    openXNotice: '请先打开或刷新 x.com',
    blockUnavailable: '拉黑接口暂不可用（X 变更或会话失效）；检测与标注不受影响',
    killSwitchActive: (reason?: string) =>
      reason ? `维护者已暂停拉黑：${reason}` : '维护者已暂停拉黑',
    synced: (version?: string) => (version ? `已更新至 v${version}` : '已更新'),
    upToDate: '已是最新',
    dailyBudgetHint:
      '批量拉黑是自动化行为，额度越高风控风险越高。被 X 临时锁定、要求验证甚至封号的后果由你自行承担。清空则恢复自适应，干净账号的额度会自动逐日爬升。',
    budgetUpdated: (value: number) => `每日拉黑额度已设为 ${value}`,
    budgetHighRisk: (value: number) =>
      `每日拉黑额度已设为 ${value}。这个额度被 X 临时锁定、强制验证甚至封号的风险显著更高，由此造成的账号后果完全由你自己承担。`,
    budgetAdaptive: '已恢复自适应额度：额度随干净日逐日自动爬升，不再封顶',
    budgetInvalid: '每日拉黑额度需为不小于 1 的数字',
    manualSyncHint: '立即重新拉取社区名单等远端数据；平时自动同步无需手动跑。',
    syncFailed: '同步失败',
    unavailable: '暂不可用',
    backgroundUnavailable: '后台未就绪',
    blockedResult: (value: number) => `已拉黑 ${value} 个`,
    restoredResult: (value: number) => `已撤销 ${value} 个`,
    failedResult: (value: number) => `失败 ${value} 个`,
    falsePositive: '误标',
    falsePositiveHint: '加入本地白名单，以后不再标注该账号',
    failed: '失败',
    unknown: '未知',
  },
  en: {
    brand: 'FeedSieve',
    brandHint:
      'A browsing companion for X: cleaner replies, and no good post missed. Open source, MIT licensed.',
    newPosts: (n: number) => `${n} new hot posts`,
    langZhOnly: 'Chinese only',
    hideRead: 'Hide read',
    allFiltered: 'You have seen all of these, or none match the language filter',
    replyNow: 'Reply',
    scopeLabel: 'Scope',
    scopeMine: 'My feed',
    scopeGlobal: 'All X',
    globalUpdated: (ago: string) => `Global list · updated ${ago} ago`,
    globalUpdatedNow: 'Global list · updated just now',
    globalEmpty: 'No global hot posts yet',
    globalEmptyHint:
      'A post joins the global list once enough FeedSieve users on different networks have seen it while it is taking off. The list updates every 5 minutes.',
    globalRefresh: 'Refresh the global list',
    globalStale: 'Cannot reach the global list right now; showing the last copy',
    hotRankUp: (n: number) => `Up ${n} places in the last half hour`,
    hotRankNew: 'New on the list',
    hotRankNewShort: 'New',
    globalUnavailable: 'The global list is unavailable right now',
    hitContribute: 'Report rule hits',
    hitContributeHint:
      'When a built-in rule marks an account, send an anonymous note of the account, the rule and a text fingerprint. Rule hits are not votes: they measure how often each rule misfires (noisy rules are turned off automatically), back up accounts that already have votes, and help pick a category. Only official rules are reported, never your custom keywords; no install ID, cookies or X account, and no extra requests to X.',
    hotContribute: 'Join the global hot list',
    hotContributeHint:
      'Shares only posts you scroll past that are heating up (1,000+ views per hour), by default at most once every 15 minutes: view and like counts, the first 280 characters and the public author profile to build the global hot list. No X account or install ID is sent, only a random ID that changes every day. Posts seen in DMs, notifications or bookmarks, protected accounts and your own posts are never sent. The extension makes no extra requests to X; uploads go straight to the FeedSieve server. Local-only mode stops it too.',
    verified: 'Verified',
    statReplies: 'Replies',
    statReposts: 'Reposts',
    statLikes: 'Likes',
    statViews: 'Views',
    statBookmarks: 'Bookmarks',
    hot: 'Hot',
    profileNav: 'Profile',
    studioNav: 'Analytics',
    studioOverviewNav: 'Overview',
    studioContentNav: 'Content',
    writeNav: 'Schedule',
    aiNav: 'AI',
    filterNav: 'Spam',
    discoverNav: 'Discover',
    creatorNav: 'Studio',
    noiseNav: 'Filter',
    muteNav: 'Keywords',
    discoverTabTitle: 'Hot posts and creator profiles',
    creatorTabTitle: 'Creator analytics, content funnel and schedule',
    hotTabTitle: 'Posts taking off right now',
    profileTabTitle: "A creator's numbers",
    studioTabTitle: 'Creator Studio analytics and payout calibration',
    writeTabTitle: 'Posting times and helpers',
    noiseTabTitle: 'Spam accounts, AI replies and keywords',
    globalTabTitle: 'Modules, language and data',
    profileNotOnProfile: 'Open a creator’s profile',
    profileNotOnProfileHint:
      'Open any creator’s profile on x.com to see their outliers, patterns and baseline here. Built from public posts X already loaded while you browse; with Local-only mode on, it stays only on this device.',
    profileEmpty: 'Scroll the profile and posts will be collected',
    profileEmptyHint:
      'It only scrolls when you hit “Complete this profile”, and makes no extra requests to X: only posts you see are collected. “Search top posts on X” collects their most-liked posts in one go.',
    profileFill: 'Complete this profile',
    profileFillHint:
      'Scrolls all the way to the bottom, continuing as soon as X loads more. While it runs, a “Stop completing” button sits in the page corner, so you can stop with the panel closed. Once per creator every 3 minutes.',
    profileFillStop: 'Stop completing',
    profileFillRunning: 'Scrolling down slowly…',
    profileFillDone: (n: number) => `Completed with ${n} more posts`,
    profileFillEnd: 'Reached the end of this profile',
    profileFillNone: 'No more posts were loaded',
    profileFillStopped: 'Stopped',
    profileFillCooldown: (minutes: number) => `Just completed, try again in ${minutes} min`,
    profileFillNotProfile: 'Completing only works on this creator’s profile page',
    profileFillFailed: 'Could not complete, try again later',
    profileFollowers: 'Followers',
    profileFollowing: 'Following',
    profileRatio: 'Ratio',
    profileJoined: (years: number) => (years < 1 ? 'Joined < 1 yr' : `Joined ${years} yr`),
    profilePostsCount: 'Posts',
    profileMedian: 'Median views',
    profileOutlierRate: 'Outlier rate',
    profileCoverage: 'Collected',
    profileCoverageValue: (n: number) => `${n}`,
    profileCoverageUnit: 'posts',
    profileBaselineHint: (sample: number, since: string) =>
      `The baseline uses originals and quotes at least 24 hours old (${sample} posts); replies, reposts and promoted posts are excluded. Posts with 3× the median views count as outliers. Collecting since ${since}.`,
    profileSampleLow: (n: number) => `${n} more original posts needed for multiples`,
    profileSort: 'Sort',
    profileSortOptions: {
      multiple: 'Multiple',
      views: 'Views',
      likes: 'Likes',
      bookmarks: 'Bookmarks',
      saveRate: 'Save rate',
      recent: 'Newest',
    },
    profileRange: 'Range',
    profileRangeOptions: { '30': '30 days', '90': '90 days', '365': '1 year', all: 'All' },
    profileIncludeReplies: 'Replies',
    profileKind: { quote: 'Quote', reply: 'Reply', pinned: 'Pinned' },
    profileEstimated: 'Under 24h old: estimated from projected 24h views',
    profileFormats: 'Formats',
    profileFormatsHint:
      'Median multiple per format (shown with at least 5 posts). Above 1× means the format beats their usual post.',
    profileFormatNames: { text: 'Text', photo: 'Photo', video: 'Video', quote: 'Quote' },
    profileFormatCount: (n: number) => `${n} posts`,
    profileHeatmap: 'Posting times',
    profileHeatmapHint:
      'In your local time, 4 hours per cell. Darker means posts from that slot did better (median multiple); a cell needs at least 2 posts.',
    profileWeekdays: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
    profileHeatCell: (day: string, from: number, to: number, value: string, count: number) =>
      `${day} ${from}:00–${to}:00 · ${value} · ${count} posts`,
    profilePatterns: 'Formats and posting times',
    profileSearchHighLikes: 'Search top posts on X',
    profileGoogle: 'Search their posts on Google',
    profileGoogleHint:
      'X search often misses posts. Google indexes most public posts and can filter by keyword and date.',
    profileGoogleKeyword: 'Keywords (optional)',
    profileGoogleRange: { any: 'Any time', y: 'Past year', m: 'Past month', w: 'Past week' },
    profileGoogleGo: 'Search on Google',
    profileCopyAiHint:
      'Copies the 20 posts with the highest multiples (no replies) as Markdown with an analysis prompt, ready for ChatGPT or Claude.',
    profileExportHint: 'Exports every post in the current filter, with all counts and multiples.',
    profileMultipleTip: (views: string, median: string, multiple: string) =>
      `${views} views · ${multiple} their median of ${median}`,
    profileMultipleOutlier: '3× or more counts as an outlier',
    profileSearchHint: (query: string) =>
      `Opens an X search: ${query}. Same as searching yourself; results are collected automatically, and the extension never pages through them for you.`,
    profileCopyAi: 'Copy top 20 for AI',
    profileCopied: 'Copied',
    profileShareImage: 'Copy insight image',
    profileShareImageHint:
      'Draws a 4:5 profile insight card (median views, outlier rate, three recent posts) and copies it to the clipboard.',
    profileImageCopied: 'Image copied',
    profileImageDownloaded: 'Image saved',
    profileExportCsv: 'Export CSV',
    profileExportMd: 'Export Markdown',
    profileExportMenu: 'Export',
    profileExported: 'Exported',
    profileReportTitle: (name: string, handle: string) => `# ${name} (@${handle}) Profile Report`,
    profileReportExportedAt: (date: string) => `Exported: ${date}`,
    profileReportProfileSection: 'Profile overview',
    profileReportFormatsSection: 'Format performance',
    profileReportPostsSection: (count: number) => `Posts (${count})`,
    profileBoardBack: 'Rankings',
    profileBoardOpenX: 'Open on X',
    profileBoardScopeGlobal: 'Global',
    profileBoardScopeLocal: 'Visited',
    profileBoardSort: 'Rank by',
    profileBoardSortOptions: {
      medianViews: 'Median views',
      breakout: 'Breakout',
      outlierRate: 'Outlier rate',
      saveRate: 'Save rate',
      followers: 'Followers',
      recent: 'Recently viewed',
    },
    profileBoardHintGlobal:
      'Precomputed every 2 hours from community-collected mature original posts over the past 30 days (min 10 posts), excluding blocklisted, reported, AI, follow-farm, and NSFW/low-engagement accounts. Click any creator to inspect and export right here.',
    profileBoardHintLocal:
      'Creator profiles you have opened on this device (computed locally, never uploaded). Click any creator to review and export.',
    profileBoardSearch: 'Filter by name or @handle…',
    profileBoardUnavailable: 'Global creator rankings are unavailable right now',
    profileBoardUnavailableHint:
      'Could not reach the server or the rankings are not ready yet. Try again later, or switch to Visited for local profiles.',
    profileBoardRetry: 'Retry',
    profileBoardLocalOnly: 'Local-only mode is on; global rankings are disabled',
    profileBoardLocalOnlyHint:
      'Turn off Local-only mode in Settings › Data & privacy to load global rankings, or switch to Visited for local profiles.',
    profileBoardMetricMedian: (v: string) => `Med ${v}`,
    profileBoardMetricBreakout: (v: string) => `Reach ${v}`,
    profileBoardMetricOutlier: (v: string) => `Outliers ${v}`,
    profileBoardMetricSave: (v: string) => `Saves ${v}`,
    profileBoardMetricSample: (n: number) => `${n} posts`,
    profileBoardInspect: (handle: string) => `Inspect @${handle}`,
    profileBoardRemoteUnavailable: 'Could not load this creator right now',
    profileActionFailed: 'Something went wrong, try again',
    profileOpenPost: 'Open post',
    profileAiHeader: (handle: string) =>
      `# @${handle}'s outlier posts (ranked by multiple of their own median)`,
    profileAiMeta: (median: string, sample: number, date: string) =>
      `Median views ${median}, baseline of ${sample} posts. Collected locally by FeedSieve, as of ${date}.`,
    profileAiAsk:
      'Analyze these posts: how the opening hooks are written, structure and pacing, and what the topics have in common. Finish with 3–5 templates I can reuse.',
    profileAiItem: (rank: number, multiple: string, views: string, likes: string, saves: string) =>
      `## ${rank}. ${multiple} · ${views} views · ${likes} likes · ${saves} bookmarks`,
    profileClear: 'Clear profile data',
    profileClearHint:
      'Deletes posts collected for creator profiles on this device (hot posts and lists are kept).',
    profileCleared: 'Cleared',
    profileClearAction: (n: number) => (n > 0 ? `Clear (${n} creators)` : 'Clear'),
    profileClearConfirm: 'Click again to confirm',
    home: 'Clean',
    briefSeen: 'Posts',
    briefHot: 'Heating up',
    briefMedian: 'Median velocity',
    viewsCount: (n: string) => `${n} views`,
    opportunityRemaining: (views: string) => `+${views} views`,
    opportunityHoursLeft: (hours: number) => `${hours}h left`,
    opportunityCompetition: (replies: number) => `${replies} replies`,
    pageMarked: 'Marked on this page',
    pageClean: 'Nothing marked on this page',
    cleanNotOnX: 'Not on an x.com page',
    cleanNotOnXHint: 'Switch to x.com to inspect accounts flagged on the current page.',
    cleanOpenX: 'Open X',
    cleanRefresh: 'Refresh',
    cleanAdjustRules: 'Adjust rules',
    cleanViewBlocked: 'Blocked list',
    cleanAllDismissedHint: 'Removing hides items from this batch without blocking or allowlisting.',
    contributionStats: (reports: number, adopted: number, rescues: number) =>
      `Reported ${reports} · Adopted ${adopted} · Rescued ${rescues}`,
    contributionStatsHint:
      'Anonymous count of your reports, adopted entries, and rescues (cached 10 min; disabled in local-only mode).',
    filterModuleDisabled: 'Filter module is disabled',
    selectForBlock: 'Include in this batch',
    blockCount: (count: number) => `Block ${count}`,
    excludeItem: 'Remove',
    excludeItemHint: 'Remove from this list without blocking or allowlisting',
    communityBlocklist: 'Community blocklist',
    communityRemaining: (count: number) => `${count} not blocked`,
    blockAll: 'Block all',
    confirmBlockAll: (count: number) => `Click again: block ${count}`,
    queueProgress: (done: number, total: number) => `${done} / ${total}`,
    keywordSummary: (custom: number, packs: number) => `${custom} custom · ${packs} packs`,
    groupFilter: 'Filtering',
    groupDisplay: 'Display',
    groupData: 'Data & privacy',
    followingTab: 'Follow protection',
    followingProtected: 'Protected follows',
    followingProtectHint:
      'Accounts you follow are never marked or blocked. Sync again after you follow new people.',
    followingLastSync: 'Last synced',
    dailyBudget: 'Daily block allowance',
    manualSync: 'Community data',
    manualSyncAction: 'Sync now',
    manageBlocked: 'Block history',
    falsePositiveList: 'Allowlist',
    insightBadgesHint:
      'Shows current velocity (views per hour; green is steady, red is heating up) at the top right of posts, plus a tier icon with follower count next to names. Hover for the tier, reach and details. Uses only data already loaded on the page; nothing is uploaded.',
    timelineViews: 'Timeline views',
    timelineViewsHint:
      'Restores view counts in the post action bar when X hides them; color-coded by reach (10K blue / 50K terracotta / 500K pill) and breakout, hover for a brief, click for post insights. Hidden in Calm mode.',
    profileLine: 'Profile popularity line',
    profileLineHint:
      'Shows a popularity line under the profile card on X: tier, followers, follow ratio, median views, outlier rate and posts collected. Click the line to open profile insight.',
    profileLineEnabled: 'Profile popularity line enabled',
    crmProfileBar: 'Profile notes & conversations bar',
    crmProfileBarHint:
      'Shows "+ Note" and "Conversations" under the profile card on X. Conversations opens native X search with zero extra requests; notes stay local and are never uploaded.',
    crmTimelineChips: 'Timeline note pills',
    crmTimelineChipsHint:
      'Shows a compact colored pill only on posts from accounts you noted; zero DOM injection for unnoted accounts. Click a pill to edit in place.',
    crmDisplayMode: 'Timeline pill label',
    crmDisplayModeHint:
      'Show your short alias or primary tag first on timeline pills; narrow cards collapse to a colored dot.',
    crmDisplayModes: { alias_first: 'Alias', tag_first: 'Tag' },
    crmAddNote: '+ Note',
    crmEditNote: 'Edit note',
    crmConversations: 'Conversations',
    crmConversationsCount: (n: number) => `${n} chats`,
    crmConversationsMentions: 'Include @mentions',
    crmConversationsHint:
      'Opens native X Latest search for replies between you and this account (no extra API calls); seen replies are remembered locally.',
    crmInteractionCounts: (me: number, them: number) => `You ${me} · Them ${them}`,
    crmInteractionDirMe: 'Me',
    crmInteractionDirThem: 'Them',
    crmSelfUnknown: 'Sign in and browse x.com once so FeedSieve detects your handle',
    crmWas: (handles: string[]) => `was ${handles.map((h) => `@${h}`).join(', ')}`,
    crmAliasLabel: 'Alias',
    crmAliasPlaceholder: 'Short nickname, e.g. Alex · SaaS',
    crmTagsLabel: 'Tags',
    crmNewTagPlaceholder: 'New tag',
    crmAddTag: 'Add',
    crmMetFromLabel: 'Met from',
    crmMetFromPlaceholder: 'Where you found or met them',
    crmMetFromLink: 'Source link',
    crmClearLink: 'Clear',
    crmNoteLabel: 'Note',
    crmNotePlaceholder: 'Stored locally only, never uploaded (⌘/Ctrl + Enter to save)',
    crmSave: 'Save',
    crmDelete: 'Delete',
    crmConfirmDelete: 'Confirm delete',
    crmNoteSaved: 'Note saved',
    crmNoteDeleted: 'Note deleted',
    crmAllNotes: 'All notes',
    crmNotesCount: (n: number) => `${n}`,
    crmSearchNotesPlaceholder: 'Search alias, @handle, tags, source…',
    crmAllTags: 'All',
    crmNoNotes: 'No account notes yet',
    crmNoMatchNotes: 'No matching notes',
    crmOpenProfile: 'Open profile',
    crmBackupTitle: 'Private account notes',
    crmBackupHint:
      'Notes and tags are private relationship data kept separate from personal config and stored locally only. Export as JSON (re-importable), CSV, or Obsidian Markdown.',
    crmBackupMeta: (count: number) => `${count} noted`,
    crmBackupStale: (days: number) => `${days}d since backup`,
    crmBackupNever: 'Back up soon',
    crmExportJson: 'JSON',
    crmExportCsv: 'CSV',
    crmExportMd: 'MD',
    crmImportJson: 'Import',
    crmExported: 'Notes exported',
    crmExportFailed: 'Export failed',
    crmImportReadFailed: 'Could not read notes file',
    crmImportInvalid: 'Not a valid FeedSieve account notes backup',
    crmImportUnsupportedVersion: 'This notes backup version is not supported',
    crmImportTooLarge: 'Notes backup must be 10 MB or smaller',
    crmImportPreviewTitle: 'Notes import preview',
    crmImportMergeLine: (backup: number, added: number, updated: number, tags: number) =>
      `Merge: ${backup} in backup (+${added} new, ${updated} updated, +${tags} tags)`,
    crmImportReplaceLine: (result: number, removed: number) =>
      `Replace: keep ${result} from backup, remove ${removed} local-only`,
    crmImportDone: (count: number) => `Imported ${count} notes`,
    crmImportApplyFailed: 'Import failed; please retry',
    crmInteractionClear: 'Local interaction memory',
    crmInteractionClearHint:
      'Passively remembers reply counts and latest 5 snippets between you and each account on this device, partitioned by signed-in handle and never uploaded. Clearing keeps your notes.',
    crmInteractionClearAction: 'Clear',
    crmInteractionClearConfirm: 'Confirm clear',
    crmInteractionCleared: 'Local interaction memory cleared',
    searchAssist: 'Advanced search under the search box',
    searchAssistHint:
      "On by default. Adds an entry to the right of X's search box that opens a full advanced-search dialog: keywords, people, dates, engagement, filters and location each have their own field, X operators can be typed directly, and filters can be saved as reusable channels or handed to Google. Turn it off here and it disappears from the page.",
    searchSidebarChannels: 'Saved channels in sidebar',
    searchSidebarChannelsHint:
      'On by default. Shows a quick-switch card at the top of X’s right sidebar once you have saved at least one channel; turn off to keep channels inside the advanced-search dialog only.',
    insight: 'Insight',
    briefTitle: 'Recently seen',
    briefEmpty: 'Scroll x.com for a while and posts that are taking off will show up here',
    hotPosts: 'Hot posts',
    hotPostsHint:
      'Posts you saw in any X tab over the last 2 hours that are getting at least 1,000 views per hour; quieter posts are left out. When everything you see is quiet, the bar drops automatically, down to 300 per hour. Heat ranks by views per hour, reach beyond followers and age. The data stays in browser memory, is cleared when the browser closes, and is never uploaded; the extension makes no extra requests to X for it. Keys: j / k to move, Enter to open, r to reply, x to hide.',
    hotEmpty: 'No hot posts yet',
    hotEmptySeen: (n: number) => `Saw ${n} posts, none taking off yet`,
    hotSeenAgo: (ago: string) => (ago === 'now' ? 'just seen' : `seen ${ago} ago`),
    hotPostedAgo: (ago: string) => (ago === 'now' ? 'just posted' : `posted ${ago} ago`),
    hotToastLocated: 'Found it on the page',
    hotToastOpened: 'Opened in a background tab',
    hotDismiss: 'Hide this post',
    hotRestore: 'Show again',
    hotToastDismissed: 'Post hidden',
    hotMuteAuthor: (handle: string) => `Hide @${handle}`,
    hotToastMuted: (handle: string) => `Hiding posts from @${handle}`,
    hotUndo: 'Undo',
    hotHiddenChip: 'Hidden',
    hotMoreFromAuthor: (n: number, handle: string) => `${n} more from @${handle}`,
    hotCollapseAuthor: 'Show less',
    hotNewArrived: (n: number) => `${n} new hot posts`,
    hotEmptyHint:
      'Hot posts come from data X already loaded while you browse. Scroll x.com for a while and this list updates by itself.',
    hotSort: 'Sort',
    hotSortOptions: {
      heat: 'Heat',
      day: '24 hours',
      opportunity: 'Reply chance',
      followers: 'Followers',
      bookmarks: 'Bookmarks',
      recent: 'Just seen',
    },
    hotRecentHint:
      'Ranked by when each post first appeared on your screen, newest on top; only posts getting at least 1,000 views per hour. Posts X preloaded but you have not scrolled to are left out, and scrolling back to a post does not move it up again.',
    hotOpportunityHint:
      'Finds the posts most worth replying to right now: ranked by estimated views still to come in the hot window ÷ existing replies. Posts older than 24 hours are excluded. Estimates only.',
    hotOpenPost: 'Open post',
    hotSortRising: 'Rising',
    hotRisingHint:
      'Posts FeedSieve users saw recently that are taking off, ranked by how fast they grew over the last half hour to an hour, reach beyond followers and age; posts older than 24 hours are left out. After 6 hours on the list a post starts to drop, and it leaves after 12; one author takes at most 2 places. "↑" shows places gained in the last half hour. Porn bait, posts X marks as sensitive and community-blocklisted authors are kept off.',
    hotDayHint:
      'Posts from the last 24 hours that people still saw in the last 3 hours, ranked by views; one author takes at most 2 places. Good for catching up on today’s big posts.',
    insightBadges: 'Velocity & tier',
    keywords: 'Keywords',
    primaryNavigation: 'Primary navigation',
    secondaryNavigation: 'Section views',
    hotFilter: 'Filter',
    language: 'Language',
    languageSetting: 'Interface language',
    aboutLinks: 'Language & about',
    githubLink: 'GitHub',
    officialSiteLink: 'Website',
    blocked: 'Blocked',
    share: 'Share on X',
    pageCleanHint: 'Nothing detected — the page list usually just needs a refresh',
    processing: 'Working…',
    selectAll: 'Select all',
    deselectAll: 'Deselect all',
    allDismissed: 'All dismissed',
    openSidePanel: 'Side Panel',
    sidePanelOpenFailed: 'Failed to open side panel',
    noPostContent: 'No post content captured',
    refreshPage: 'Refresh accounts on this page',
    noBlocked: 'No blocked accounts yet',
    blockedTweet: 'View post',
    missedAccount: 'Missed account',
    missedAccountHint: 'Enter an @handle or paste an X profile URL',
    markSpamAndBlock: 'Block',
    manualReason: 'Reason',
    manualReasonPlaceholder: 'Choose a reason',
    manualOnly: 'Block only (no community vote)',
    invalidHandle: 'Enter a valid X handle or profile URL',
    manualBlocked: (handle: string) => `Blocked @${handle}`,
    manualBlockHint: "Not detected? Use the Block button at a post's bottom-right",
    queueRunning: 'Running',
    queuePaused: 'Paused',
    queueCompleted: 'Completed',
    queueCancelled: 'Cancelled',
    safetyQuota: (used: number, limit: number) => `${used}/${limit} used today`,
    queuePausedQuota: (limit: number) =>
      `Today's allowance is used up (${limit} per 24 hours). You can continue, but X may temporarily restrict the account.`,
    queuePausedRateLimit:
      'Too many requests in a short window. Paused — try again in about 15 minutes.',
    pause: 'Pause',
    resume: 'Resume',
    resumeAnyway: 'Continue anyway',
    cancel: 'Cancel',
    syncFollowing: 'Sync following list',
    resyncFollowing: 'Restart following sync',
    syncFollowingWorking: (count: number) => `Syncing · ${count} read`,
    syncFollowingInterrupted: 'The previous sync was interrupted; existing protection is intact',
    keywordRules: 'Keyword rules',
    keywordRulesHint: 'Matches are highlighted; you decide whether to block them.',
    keywordPlaceholder: 'Add a word or phrase to highlight',
    addKeyword: 'Add',
    myKeywords: 'My keywords',
    noCustomKeywords: 'No custom keywords yet',
    officialKeywords: 'Official preset lists',
    subscribeKeywordPack: 'Subscribe to this pack',
    unsubscribeKeywordPack: 'Unsubscribe from this pack',
    syncKeywordPacks: 'Sync rule packs',
    keywordPacksSynced: (version?: string) =>
      version ? `Rule packs updated to v${version}` : 'Rule packs synced',
    removeKeyword: 'Remove',
    keywordAdded: 'Keyword added; X will be rescanned now',
    keywordInvalid: 'Keywords must be 1–80 characters',
    keywordLimit: 'You can add up to 80 custom keywords',
    contributeKeyword: 'Contribute to official wordpacks',
    keywordContributed: 'Submitted anonymously; will be reviewed for official wordpacks',
    personalConfig: 'Backup & migration',
    personalConfigHint:
      'Back up keywords, module switches, clean UI, posting schedule, and display preferences. Nothing is uploaded; accounts, lists, following, article backups, and X sign-in data are excluded.',
    exportPersonalConfig: 'Export',
    importPersonalConfig: 'Import',
    personalConfigExported: 'Personal config downloaded',
    personalConfigExportFailed: 'Could not export config',
    personalConfigReadFailed: 'Could not read this config file',
    personalConfigInvalid: 'This is not a valid FeedSieve personal config',
    personalConfigUnsupportedVersion: 'This config version is not supported yet',
    personalConfigFileTooLarge: 'Config files must be 256 KB or smaller',
    personalConfigPreview: 'Import preview',
    personalConfigCustomPreview: (
      backup: number,
      result: number,
      added: number,
      existing: number,
    ) =>
      `Custom keywords: ${backup} in backup, ${result} after import (${added} added, ${existing} already here)`,
    personalConfigReplaceCustomPreview: (result: number, removed: number) =>
      `Custom keywords: keep ${result} from the backup and remove ${removed} local-only entries`,
    personalConfigCategories: (count: number) => `${count} category subscriptions will change`,
    personalConfigRules: (count: number) => `${count} official rules will change`,
    personalConfigPreferences: (count: number) => `${count} display preferences will change`,
    personalConfigSection: (
      section:
        | 'uiSettings'
        | 'composeSchedule'
        | 'modules'
        | 'searchAssist'
        | 'insight'
        | 'crmSettings'
        | 'aiDisplay'
        | 'shareSettings'
        | 'tweetShotPrefs'
        | 'customFilterRules'
        | 'studioSettings'
        | 'blockSafetyBudget'
        | 'communityPackSubscriptions',
      count: number,
    ) => {
      switch (section) {
        case 'uiSettings':
          return `Clean UI (${count})`;
        case 'composeSchedule':
          return `Posting schedule & editor (${count})`;
        case 'modules':
          return `Module switches (${count})`;
        case 'searchAssist':
          return `Advanced search & channels (${count})`;
        case 'insight':
          return `Insight display switches (${count})`;
        case 'crmSettings':
          return `Account note display preferences (${count})`;
        case 'aiDisplay':
          return `AI check display preferences (${count})`;
        case 'shareSettings':
          return `Share link preferences (${count})`;
        case 'tweetShotPrefs':
          return `Tweet screenshot preferences (${count})`;
        case 'customFilterRules':
          return `Custom filter rules (${count})`;
        case 'studioSettings':
          return `Creator Studio preferences (${count})`;
        case 'blockSafetyBudget':
          return `Daily block budget (${count})`;
        case 'communityPackSubscriptions':
          return `Community filter packs (${count})`;
      }
    },
    personalConfigIgnored: (categories: number, rules: number) =>
      `Unavailable items skipped: ${categories} categories and ${rules} rules`,
    personalConfigNoChanges: 'This backup matches the current settings',
    personalConfigOn: 'On',
    personalConfigOff: 'Off',
    personalConfigMore: (count: number) => `${count} more`,
    personalConfigMerge: 'Merge import',
    personalConfigReplace: 'Replace import',
    personalConfigCancel: 'Cancel',
    personalConfigMergeLimit: (count: number) =>
      `Merge would create ${count} keywords, above the 80-keyword limit. Use replace import instead.`,
    personalConfigImported: 'Personal config imported; only local settings changed',
    personalConfigApplyFailed: 'Import did not finish; check local settings before trying again',
    undo: 'Unblock',
    undoAll: 'Unblock all',
    settings: 'Settings',
    globalNav: 'Settings',
    goBack: 'Back',
    settingsGroupBase: 'General',
    settingsGroupDiscover: 'Discover & Create',
    settingsGroupShield: 'Filter & Shield',
    settingsGroupSystem: 'System',
    settingsNavProfile: 'Profile & notes',
    settingsNavWrite: 'Schedule & compose',
    settingsNavFilter: 'Filter & cleaner UI',
    settingsNavAi: 'AI detection',
    settingsNavLists: 'Lists',
    settingsNavBridge: 'Bookmarks & Bridge',
    settingsStateOn: 'On',
    settingsStateOff: 'Off',
    settingsStateLocal: 'Local',
    settingsStateCloud: 'Sync',
    settingsWindowsShort: (n: number) => `${n}w`,
    settingsKeywordsShort: (custom: number, packs: number) => `${custom} · ${packs} packs`,
    settingsShareSection: 'Share & links',
    settingsSearchSection: 'Search assist',
    settingsPrivacySection: 'Privacy & sync',
    settingsLocalCacheSection: 'Local cache',
    settingsBackupSection: 'Config & backups',
    settingsNotesBackupSection: 'Notes & articles',
    settingsArticleBackupsSection: 'Article backups',
    settingsDisplaySection: 'Display',
    settingsComposeAssistSection: 'Composer helpers',
    settingsAiDisplaySection: 'Detection & display',
    groupModules: 'Features',
    moduleSwitches: 'Modules',
    moduleSettingsGroup: 'Module settings',
    currentPageSettings: (title: string) => `This page · ${title}`,
    moduleSwitchesHint:
      'Turning a module off hides its tab and stops its page features and injection. Local data is kept and comes back when you turn it on again.',
    moduleHotHint:
      'Velocity and tier labels, live on-post data insights, hot-post collection, and read tracking.',
    moduleProfileHint:
      'Profile popularity line, private notes & conversations, and profile post collection and filling.',
    moduleStudioHint:
      'Creator Studio analytics, payout calibration, on-page helpers and optional home card.',
    moduleWriteHint: 'Composer scheduling, posting cadence, and article editor helpers.',
    moduleAiModuleHint: 'AI pills, fold bars, and the check button next to replies.',
    moduleFilterHint: 'Auto-highlight, UI cleanup, spam rules and lists.',
    moduleAi: 'AI labels',
    moduleAiHint:
      'AI pills, fold bars, and the check button next to replies on X. Turning this off removes them from the page; the AI tab in the popup still runs manual checks.',
    moduleClean: 'Cleaner UI',
    moduleCleanHint:
      'Hides For You, trends, who to follow, promoted posts, the Promote button on your own posts, Grok and all metrics (Calm mode), and switches to a system font that renders Chinese properly. Everything is off by default; turn this on, then pick the items you want below. Appearance only.',
    cleanForYou: 'Hide “For You”',
    cleanForYouHint: 'Hides the For You tab on home and stays on Following.',
    cleanSearchLatest: 'Default search to Latest',
    cleanSearchLatestHint: 'Switches search results to the chronological Latest tab automatically.',
    cleanWideTimeline: 'Wide focus mode',
    cleanWideTimelineHint: 'Hides the right sidebar and widens the main timeline.',
    cleanTrends: 'Hide trends',
    cleanTrendsHint: 'Hides the trends and trending topics module in the right column.',
    cleanWhoToFollow: 'Hide who to follow',
    cleanWhoToFollowHint: 'Hides the “Who to follow” module in the right column.',
    cleanPromoted: 'Hide promoted posts',
    cleanPromotedHint: 'Hides posts marked as ad or promoted in the timeline.',
    cleanPromoteButton: 'Hide the Promote button',
    cleanPromoteButtonHint: 'Hides the Promote button X shows on your own posts.',
    cleanGrok: 'Hide Grok',
    cleanGrokHint:
      'Hides Grok entries in the left navigation, floating drawer, and on posts (including the action bar).',
    cleanPremiumReplies: 'Dim thin verified replies',
    cleanPremiumRepliesHint:
      'Reduces opacity of short replies by verified accounts, so “bought a blue check for the reply slot” accounts stand out less.',
    cleanMetrics: 'Hide all metrics (Calm mode)',
    cleanMetricsHint:
      'Hides view, like, repost, reply and follower counts, notification badges, plus FeedSieve velocity and tier badges. Spam highlights, AI checks and blocking stay active.',
    cleanFont: 'System font',
    cleanFontHint:
      'Chirp and XVF have no Chinese glyphs. Use PingFang SC and other system fonts for Chinese text.',
    postActionsTitle: 'Share menu extras',
    actionMediaDownload: 'Download media',
    actionMediaDownloadHint:
      'Off by default. Shows in the share menu only on posts with their own media (never in the action bar).',
    actionThreadUnroll: 'Thread reader / Markdown',
    actionThreadUnrollHint:
      'Off by default. Shows in the share menu only on detail pages with ≥2 same-author thread posts.',
    actionInlineTranslate: 'On-device translate',
    actionInlineTranslateHint:
      'Off by default. Shows in the share menu only on foreign-language posts via Chrome 138+ Translator API.',
    moduleCompose: 'Composer helpers',
    moduleComposeHint: 'Composer scheduling, posting cadence, and the article editor.',
    cadence: 'Posting cadence',
    cadenceHint:
      'Which days and windows you post in, how many per hour at most, random minutes and how far ahead to schedule.',
    cadenceMeta: (n: number) => `${n} window${n === 1 ? '' : 's'}`,
    composeHelper: 'Schedule dialog shortcuts',
    composeHelperHint:
      'Only at the top of X’s schedule dialog: next open slot, +1h, +3h, tomorrow, same as last, ±15 min. The composer itself is untouched.',
    articleHelper: 'Article editor',
    articleHelperHint:
      'Paste Markdown into the X article editor to format it; a leading # heading becomes the title. A panel shows word count, reading time and outline, and imports .md files. ⌘⇧V pastes plain text.',
    moduleShare: 'Share menu',
    moduleShareHint:
      'Strips tracking parameters from X’s native Copy link and adds preview link, “Copy as Markdown”, “Screenshot tweet” and “Copy post and replies” to X’s share menu.',
    shareNativeClean: 'Native Copy link',
    shareNativeCleanHint:
      'Strips tracking params (?s=, &t=) from X’s native Copy link, or rewrites it to your chosen preview domain. Armed only for that click; never alters other copying.',
    shareNativeModes: { strip: 'Clean', preview: 'Preview', off: 'Off' },
    sharePreviewLink: 'Preview link',
    sharePreviewOff: 'Off',
    sharePreviewLinkHint:
      'Choose an embed proxy (fixupx / fxtwitter / vxtwitter) for richer images and video in Discord or Telegram. Hold Alt/Option on fixupx or fxtwitter to append /en for inline translation. Text only; no requests are sent to proxy domains.',
    hotSettings: 'Hot settings',
    profileSettings: 'Profile settings',
    studioSettings: 'Analytics settings',
    studioPageEnhance: 'On-page studio helpers',
    studioPageEnhanceHint:
      'Adds a 15-metric export bar on Content analytics, restores Untitled video labels, and overlays RPM calibration on Rewards.',
    studioSidebarCard: 'Home sidebar quick card',
    studioSidebarCardHint:
      'Off by default. Shows a compact 3-line creator summary card in the X home right column.',
    studioClear: 'Clear local Creator Studio data',
    studioClearAction: 'Clear',
    studioClearHint:
      'Deletes locally stored analytics snapshots (daily views, 15-metric content, audience, video, payouts). Your X account is untouched.',
    studioCleared: 'Local Creator Studio data cleared',
    writeSettings: 'Schedule settings',
    aiSettings: 'AI settings',
    filterSettings: 'Spam settings',
    filterRules: 'Spam rules',
    autoMark: 'Auto-highlight',
    autoMarkHint:
      'Put a yellow box with the reason on suspicious accounts in replies, timelines and notifications.',
    general: 'General',
    about: 'About',
    weekly: 'Feedsieve Weekly',
    versionLabel: 'Version',
    strength: 'Detection level',
    autoContribute: 'List uploads',
    localOnly: 'Local-only mode',
    localOnlyHint:
      'Keep detection and blocking on this device without community uploads. When uploads are on, accounts you block send their handle, the evidence behind the call, and their publicly visible posts and bio for spam analysis and correction.',
    allowlistEmpty: 'No allowlisted accounts yet',
    recommendListTitle: 'Recommended',
    recommendListEmpty: 'None yet',
    allowlistAddLabel: 'Add to allowlist',
    allowlistPlaceholder: 'Enter an @handle or paste an X profile URL',
    allowlistAdd: 'Add',
    allowlistAdded: (handle: string) => `Added to allowlist: @${handle}`,
    removeAllowlist: 'Remove from allowlist and resume marking',
    openXNotice: 'Open or refresh x.com first',
    blockUnavailable:
      'Block endpoint unavailable (X changed or session expired); detection unaffected',
    killSwitchActive: (reason?: string) =>
      reason ? `Blocking paused by maintainers: ${reason}` : 'Blocking paused by maintainers',
    synced: (version?: string) => (version ? `Updated to v${version}` : 'Updated'),
    upToDate: 'Up to date',
    dailyBudgetHint:
      'Bulk blocking is automated. A higher allowance means a higher risk of a temporary lock, verification wall or suspension by X, at your own risk. Clear the field to restore an adaptive allowance that grows with every clean day, with no cap.',
    budgetUpdated: (value: number) => `Daily block allowance set to ${value}`,
    budgetHighRisk: (value: number) =>
      `Daily block allowance set to ${value}. At this level the risk of a temporary lock, forced verification or suspension by X rises significantly, and any account consequences are entirely yours.`,
    budgetAdaptive: 'Adaptive allowance restored: it now grows with each clean day, with no cap',
    budgetInvalid: 'Daily block allowance must be at least 1',
    manualSyncHint:
      'Re-fetch the community lists and other remote data now; auto-sync normally needs no manual run.',
    syncFailed: 'Sync failed',
    unavailable: 'Unavailable',
    backgroundUnavailable: 'Background service is not ready',
    blockedResult: (value: number) => `${value} blocked`,
    restoredResult: (value: number) => `${value} unblocked`,
    failedResult: (value: number) => `${value} failed`,
    falsePositive: 'Not spam',
    falsePositiveHint: 'Add to your local allowlist and stop marking this account',
    failed: 'Failed',
    unknown: 'Unknown',
    siteBlacklist: 'Blacklist on the site',
    siteWhitelist: 'Whitelist on the site',
    siteKeywords: 'Keyword packs on the site',
  },
} as const;

export function defaultUiLanguage(): UiLanguage {
  return 'zh';
}

export async function getUiLanguage(): Promise<UiLanguage> {
  const result = await browser.storage.local.get(LANGUAGE_KEY);
  const value = result[LANGUAGE_KEY];
  return value === 'zh' || value === 'en' ? value : defaultUiLanguage();
}

export async function setUiLanguage(language: UiLanguage): Promise<void> {
  await browser.storage.local.set({ [LANGUAGE_KEY]: language });
}

export function subscribeUiLanguage(onChange: (language: UiLanguage) => void): () => void {
  const listener = (changes: Record<string, unknown>, areaName: string) => {
    if (areaName !== 'local' || !changes[LANGUAGE_KEY]) {
      return;
    }
    const next = (changes[LANGUAGE_KEY] as { newValue?: unknown }).newValue;
    if (next === 'zh' || next === 'en') {
      onChange(next);
    }
  };
  browser.storage.onChanged.addListener(listener);
  return () => browser.storage.onChanged.removeListener(listener);
}

// （分类标签已收敛到 @feedsieve/shared，见文件头部 categoryLabel 委托）

export function localizedDetectionReason(
  language: UiLanguage,
  detection: { source: string; ruleId?: string | null; reason: string },
): string {
  const hostname = detection.reason.match(/[（(]([^()（）]+)[）)]/)?.[1];
  if (detection.ruleId?.startsWith('keyword:')) {
    // “heuristic”只是 Detector 内部接口名；用户词库要显示人话，不能泄露 rule id。
    const raw = detection.reason.replace(/^启发式：/, '');
    if (language === 'zh') {
      return raw;
    }
    // 词库短语本身是中文（官方库 630 条成人话术），前缀与命中字段翻给英文用户，
    // 短语保留原样便于核对词包。
    const fieldValue = raw.match(/·\s*(昵称|账号|正文|简介)$/)?.[1];
    const fieldEn: Record<string, string> = {
      昵称: 'name',
      账号: 'handle',
      正文: 'post',
      简介: 'bio',
    };
    const stripped = raw.replace(/·\s*(昵称|账号|正文|简介)$/, '');
    const prefix = stripped.startsWith('命中你的关键词：') ? 'Custom keyword: ' : 'Official rule: ';
    const body = stripped.replace(/^(?:命中你的关键词|命中官方规则)：/, '');
    return `${prefix}${body}${fieldValue ? ` · ${fieldEn[fieldValue]}` : ''}`;
  }
  if (language === 'zh') {
    switch (detection.ruleId) {
      case 'blocked':
        return 'X 仍在显示你已拉黑的账号';
      case 'local-repeat':
        return '多个账号发布了高度相似的内容';
      case 'list':
        return '社区名单中的垃圾账号';
      case 'community-fingerprint':
      case 'community-fingerprint-sim':
        return '与已确认垃圾账号发布的内容高度相似';
      case 'community-domain':
        return hostname ? `包含社区确认的可疑链接（${hostname}）` : '包含社区确认的可疑链接';
      case 'default-name-digits':
        return '账号资料疑似批量生成';
      case 'spam-link-hint':
        return hostname ? `包含可疑推广链接（${hostname}）` : '包含可疑推广链接';
      case 'templated-text':
        return '内容包含常见垃圾导流特征';
      case 'porn-bait-zh':
        return '内容包含成人引流特征';
      case 'adult-traffic-bait':
        return '内容包含成人引流话术';
      case 'weak-signal-combo':
      case 'fresh-account-combo':
        // 规则理由本身就是证据清单（「批量注册特征 + …」「新注册小号 + …」），直接透出
        return detection.reason;
      default:
        return '检测到可疑垃圾特征';
    }
  }
  switch (detection.ruleId) {
    case 'blocked':
      return 'Blocked account still shown by X';
    case 'local-repeat':
      return 'Highly similar content posted by multiple accounts';
    case 'list':
      return 'Known spam account';
    case 'community-fingerprint':
      return 'Very similar to content from confirmed spam accounts';
    case 'community-fingerprint-sim':
      return 'Similar to content from confirmed spam accounts';
    case 'community-domain':
      return hostname ? `Community-listed domain · ${hostname}` : 'Community-listed domain';
    case 'default-name-digits':
      return 'Default name and random digits';
    case 'spam-link-hint':
      return hostname ? `Suspicious promotion link · ${hostname}` : 'Suspicious promotion link';
    case 'templated-text':
      return 'Templated spam wording';
    case 'porn-bait-zh':
      return 'Adult-content bait wording';
    case 'adult-traffic-bait':
      return 'Adult-content traffic bait';
    case 'weak-signal-combo':
      return 'Batch-registration account with suspicious content';
    case 'fresh-account-combo':
      return 'Newly registered account with suspicious content';
    default:
      return 'Spam pattern detected';
  }
}
