import { getPublicRoster } from '../roster';
import { siteOgSvg, listCardOgSvg, type ListOgStat } from './og';
/**
 * OG 分享图路由：/og/site.png、/og/lists/{page}.png。
 *
 * 单独成模块只为一件事：光栅化要拉 @resvg/resvg-wasm 与它的 wasm 模块，那是启动路径上
 * 最重的一块，而分享图只有爬虫和分享卡片会请求。api.ts 用动态 import 接进来，
 * 让扩展上报的 /v1/* 冷启动不必为它买单。
 */
import { renderOgPng, feedSieveLogo } from './og-render';

export async function handleOg(
  request: Request,
  env: Cloudflare.Env,
  pathname: string,
  origin: string,
): Promise<Response | null> {
  const logo = await feedSieveLogo(env, origin);
  const pngHeaders = {
    'Content-Type': 'image/png',
    'Cache-Control': 'public, max-age=1800, s-maxage=7200',
  };
  try {
    if (pathname === '/og/site.png') {
      const roster = await getPublicRoster(env);
      const svg = siteOgSvg(
        {
          blacklistCount: roster?.blacklist.count ?? 0,
          whitelistCount: roster?.whitelist.maintained.length ?? 0,
        },
        logo,
      );
      return new Response(await renderOgPng(env, svg, origin), { headers: pngHeaders });
    }
    const listCard = pathname.match(/^\/og\/lists\/([a-z-]+)\.png$/);
    if (listCard) {
      const key = listCard[1];
      if (!key) return null;
      const stat = await listOgStat(env, key);
      if (!stat) return null;
      const svg = listCardOgSvg(stat, logo);
      return new Response(await renderOgPng(env, svg, origin), { headers: pngHeaders });
    }
    return null;
  } catch {
    // OG 只是分享预览，组件初始化失败等不阻断页面加载
    return null;
  }
}

/** 四张公示卡共用的卡面数据：首页/名单页的取数口径与其 SSR loader 严格同源。 */
async function listOgStat(
  env: Cloudflare.Env,
  page: string,
): Promise<(ListOgStat & { page: string }) | null> {
  const roster = await getPublicRoster(env);
  const base: ListOgStat & { page: string } = {
    page,
    title: '黑名单公示',
    line: '拉黑票 − 误标票 ≥ 3',
    big: `${roster?.blacklist.count ?? 0}`,
    bigLabel: '条黑名单账号',
    sub: roster ? `快照 ${roster.snapshot_version}` : '快照加载中',
  };
  if (page === 'whitelist') {
    base.title = '推荐白名单';
    base.big = `${roster?.whitelist.maintained.length ?? 0}`;
    base.bigLabel = '个入册账号';
    base.line = '自动豁免标注';
    base.sub = roster ? '与扩展执行豁免口径同源' : '快照加载中';
  } else if (page === 'rescue') {
    base.title = '社区抢救名单';
    base.big = `${roster?.whitelist.verified.length ?? 0}`;
    base.bigLabel = '条抢救记录';
    base.line = '经社区复核撤销误标后入册';
    base.sub = roster ? '与扩展执行豁免口径同源' : '快照加载中';
  } else if (page === 'keywords') {
    base.title = '开源词库';
    base.big = '全量';
    base.bigLabel = '公开规则公示';
    base.line = '与扩展执行的规则同源同版本';
    base.sub = roster ? '官方词库包 · 审阅后入库' : '';
  } else if (page === 'apply') {
    base.title = '申请与申诉';
    base.big = '邮箱';
    base.bigLabel = '验证后复核';
    base.line = '邮箱验证后进维护者复核队列';
    base.sub = '推荐白名单入册说明或误标申诉';
  } else if (page !== 'blacklist') {
    return null;
  }
  return base;
}
