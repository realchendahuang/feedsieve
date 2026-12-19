import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  OBSIDIAN_MANAGED_END,
  OBSIDIAN_MANAGED_START,
  buildObsidianBookmarkFilename,
  type BridgeBookmarkItem,
} from '@feedsieve/shared';
import { afterEach, describe, expect, it } from 'vitest';
import { runCli } from './cli';
import { getTokenFilePath, readDraftQueue, writeVaultScope } from './storage';

function captureCli() {
  const out: string[] = [];
  const err: string[] = [];
  return {
    out,
    err,
    io: {
      stdout: (line: string) => out.push(line),
      stderr: (line: string) => err.push(line),
    },
  };
}

describe('feedsieve CLI', () => {
  const tempDirs: string[] = [];

  function makeTempDir(prefix = 'feedsieve-cli-'): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
    tempDirs.push(dir);
    return dir;
  }

  afterEach(() => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir && fs.existsSync(dir)) {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
  });

  it('status / pair 完整流程与 0600 权限落盘', async () => {
    const dataDir = makeTempDir();

    // 初始未配对状态
    const c1 = captureCli();
    expect(await runCli(['status', '--data-dir', dataDir, '--json'], c1.io)).toBe(0);
    const s1 = JSON.parse(c1.out.join('\n')) as { paired: boolean; scopes: string[] };
    expect(s1.paired).toBe(false);
    expect(s1.scopes).toEqual([]);

    // 非法配对码拒绝
    const cBad = captureCli();
    expect(await runCli(['pair', '--code', '1234', '--data-dir', dataDir, '--json'], cBad.io)).toBe(
      1,
    );

    // 正常配对
    const cPair = captureCli();
    expect(
      await runCli(
        [
          'pair',
          '--code',
          '419730',
          '--scopes',
          'hot,bookmarks,profile',
          '--draft',
          '--data-dir',
          dataDir,
          '--json',
        ],
        cPair.io,
      ),
    ).toBe(0);
    const pairJson = JSON.parse(cPair.out.join('\n')) as {
      ok: boolean;
      scopes: string[];
      draftChannelEnabled: boolean;
    };
    expect(pairJson.ok).toBe(true);
    expect(pairJson.scopes).toEqual(['hot', 'bookmarks', 'profile']);
    expect(pairJson.draftChannelEnabled).toBe(true);
    expect(fs.statSync(getTokenFilePath(dataDir)).mode & 0o777).toBe(0o600);

    // 配对后 status
    const c2 = captureCli();
    expect(await runCli(['status', '--data-dir', dataDir, '--json'], c2.io)).toBe(0);
    const s2 = JSON.parse(c2.out.join('\n')) as { paired: boolean; scopes: string[] };
    expect(s2.paired).toBe(true);
    expect(s2.scopes).toEqual(['hot', 'bookmarks', 'profile']);
  });

  it('hot / bookmarks / profile / studio 严格按授权 Scope 隔离与检索', async () => {
    const dataDir = makeTempDir();

    // 先仅授权 hot + bookmarks + profile（故意不授权 crm 与 studio）
    const p = captureCli();
    expect(
      await runCli(
        ['pair', '--code', '888888', '--scopes', 'hot,bookmarks,profile', '--data-dir', dataDir],
        p.io,
      ),
    ).toBe(0);

    // 写入本地测试 Vault（含 crm 与 studio 以验证越权裁剪）
    writeVaultScope(dataDir, 'hot', [
      { id: '1', authorHandle: 'ai_spammer', text: 'AI slop', score: 99, aiLabel: 'ai' },
      {
        id: '2',
        authorHandle: 'real_builder',
        text: 'Local-first architecture deep dive',
        opportunityScore: 95,
        replyOpportunity: '补充实测延迟数据',
        aiLabel: 'human',
      },
      { id: '3', authorHandle: 'dev_two', text: 'Second hot post', score: 70, aiLabel: 'human' },
    ]);
    writeVaultScope(dataDir, 'bookmarks', [
      {
        tweetId: '100',
        authorHandle: 'karpathy',
        text: 'Prompts + verification loops',
        bookmarkedAt: Date.UTC(2026, 2, 10),
        tags: ['ai', 'eval'],
      },
      {
        tweetId: '101',
        authorHandle: 'simonw',
        text: 'SQLite and local tools',
        bookmarkedAt: Date.UTC(2026, 2, 11),
        note: '本地数据库参考',
      },
      {
        tweetId: '102',
        authorHandle: 'karpathy',
        text: 'Deleted bookmark should not show',
        bookmarkedAt: Date.UTC(2026, 2, 12),
        deletedAt: Date.UTC(2026, 2, 13),
      },
    ]);
    writeVaultScope(dataDir, 'profile', [
      {
        handle: 'karpathy',
        displayName: 'Andrej Karpathy',
        followersCount: 1_200_000,
        avgViews: 200_000,
      },
    ]);
    writeVaultScope(dataDir, 'crm', [
      { handle: 'karpathy', note: '高度机密 CRM 备注', interactionCount: 4 },
    ]);
    writeVaultScope(dataDir, 'studio', {
      period: '28d',
      funnel: [
        { key: 'impressions', label: '曝光', value: 180_000 },
        { key: 'bookmarks', label: '书签', value: 2_400 },
      ],
      heatmap: [{ day: 2, hour: 21, score: 98 }],
    });

    // 1. hot: 自动过滤 aiLabel==='ai' 并按分排序
    const cHot = captureCli();
    expect(await runCli(['hot', '--limit', '1', '--data-dir', dataDir, '--json'], cHot.io)).toBe(0);
    const hotRes = JSON.parse(cHot.out.join('\n')) as {
      total: number;
      items: Array<{ id: string }>;
    };
    expect(hotRes.total).toBe(2);
    expect(hotRes.items.map((x) => x.id)).toEqual(['2']);

    // 2. bookmarks: 按关键词 + 作者检索且忽略软删除项
    const cBm = captureCli();
    expect(
      await runCli(
        [
          'bookmarks',
          '--author',
          '@Karpathy',
          '--query',
          'verification',
          '--data-dir',
          dataDir,
          '--json',
        ],
        cBm.io,
      ),
    ).toBe(0);
    const bmRes = JSON.parse(cBm.out.join('\n')) as { items: Array<{ tweetId: string }> };
    expect(bmRes.items.map((x) => x.tweetId)).toEqual(['100']);

    // 3. profile: 未授权 crm 时严禁返回 crm 数据！
    const cProfileTrimmed = captureCli();
    expect(
      await runCli(['profile', '@Karpathy', '--data-dir', dataDir, '--json'], cProfileTrimmed.io),
    ).toBe(0);
    const profRes = JSON.parse(cProfileTrimmed.out.join('\n')) as {
      authorizedScopes: string[];
      profile: { followersCount: number };
      crm?: unknown;
    };
    expect(profRes.authorizedScopes).toEqual(['profile']);
    expect(profRes.profile.followersCount).toBe(1_200_000);
    expect(profRes.crm).toBeUndefined();

    // 4. studio: 未授权时必须拒绝
    const cStudioDenied = captureCli();
    expect(await runCli(['studio', '--data-dir', dataDir, '--json'], cStudioDenied.io)).toBe(1);
    expect(JSON.parse(cStudioDenied.out.join('\n')).error).toBe('scope_not_authorized');

    // 重新授权包含 crm 与 studio 后，profile 带 crm、studio 正常可读
    const p2 = captureCli();
    expect(
      await runCli(
        ['pair', '--code', '888889', '--scopes', 'profile,crm,studio', '--data-dir', dataDir],
        p2.io,
      ),
    ).toBe(0);

    const cProfileFull = captureCli();
    expect(
      await runCli(['profile', 'karpathy', '--data-dir', dataDir, '--json'], cProfileFull.io),
    ).toBe(0);
    const profFull = JSON.parse(cProfileFull.out.join('\n')) as {
      crm: { note: string };
    };
    expect(profFull.crm.note).toBe('高度机密 CRM 备注');

    const cStudioOk = captureCli();
    expect(await runCli(['studio', '--data-dir', dataDir, '--json'], cStudioOk.io)).toBe(0);
    const studioRes = JSON.parse(cStudioOk.out.join('\n')) as {
      data: { funnel: Array<{ key: string }> };
    };
    expect(studioRes.data.funnel).toHaveLength(2);
  });

  it('sync --to <tmp> 幂等镜像为 Obsidian Markdown 并 100% 保护用户手写批注', async () => {
    const dataDir = makeTempDir();
    const obsidianDir = makeTempDir('feedsieve-obsidian-');

    const p = captureCli();
    expect(
      await runCli(
        ['pair', '--code', '777777', '--scopes', 'bookmarks', '--data-dir', dataDir],
        p.io,
      ),
    ).toBe(0);

    const bookmarkV1: BridgeBookmarkItem = {
      tweetId: '20260401001',
      authorHandle: 'dhh',
      authorDisplayName: 'DHH',
      text: 'Small sharp tools win over bloated platforms.',
      bookmarkedAt: Date.UTC(2026, 3, 1, 9, 0, 0),
      metrics: { views: 10_000, likes: 500 },
      tags: ['tools', 'craft'],
    };
    writeVaultScope(dataDir, 'bookmarks', [bookmarkV1]);

    const expectedFile = path.join(obsidianDir, buildObsidianBookmarkFilename(bookmarkV1));

    // 1. --dry-run 不落盘
    const cDry = captureCli();
    expect(
      await runCli(
        ['sync', '--to', obsidianDir, '--dry-run', '--data-dir', dataDir, '--json'],
        cDry.io,
      ),
    ).toBe(0);
    const dryJson = JSON.parse(cDry.out.join('\n')) as { created: number; dryRun: boolean };
    expect(dryJson.dryRun).toBe(true);
    expect(dryJson.created).toBe(1);
    expect(fs.existsSync(expectedFile)).toBe(false);

    // 2. 首次正式同步
    const cSync1 = captureCli();
    expect(
      await runCli(['sync', '--to', obsidianDir, '--data-dir', dataDir, '--json'], cSync1.io),
    ).toBe(0);
    const s1 = JSON.parse(cSync1.out.join('\n')) as {
      created: number;
      updated: number;
      unchanged: number;
    };
    expect(s1).toMatchObject({ created: 1, updated: 0, unchanged: 0 });
    expect(fs.existsSync(expectedFile)).toBe(true);

    // 3. 用户在托管区外添加手写批注与自定义 Frontmatter 字段
    const initialContent = fs.readFileSync(expectedFile, 'utf8');
    expect(initialContent).toContain(OBSIDIAN_MANAGED_START);
    expect(initialContent).toContain(OBSIDIAN_MANAGED_END);
    const userNoteBlock = '\n## 我的手写思考\n\n这段必须永久保留，同步绝对不能覆盖！\n';
    const userEdited =
      initialContent.replace('source: "feedsieve"', 'source: "feedsieve"\nmy_rating: 5') +
      userNoteBlock;
    fs.writeFileSync(expectedFile, userEdited, 'utf8');

    // 4. 重复同步（无变更）：完全幂等
    const cSync2 = captureCli();
    expect(
      await runCli(['sync', '--to', obsidianDir, '--data-dir', dataDir, '--json'], cSync2.io),
    ).toBe(0);
    const s2 = JSON.parse(cSync2.out.join('\n')) as {
      created: number;
      updated: number;
      unchanged: number;
    };
    expect(s2).toMatchObject({ created: 0, updated: 0, unchanged: 1 });
    expect(fs.readFileSync(expectedFile, 'utf8')).toBe(userEdited);

    // 5. 书签内容与互动数更新后再次同步：更新托管区，用户手写批注 100% 保留
    writeVaultScope(dataDir, 'bookmarks', [
      {
        ...bookmarkV1,
        metrics: { views: 55_000, likes: 2_300 },
        threadCombinedText: 'Part 1\n\nPart 2: Craft matters.',
      },
    ]);
    const cSync3 = captureCli();
    expect(
      await runCli(['sync', '--to', obsidianDir, '--data-dir', dataDir, '--json'], cSync3.io),
    ).toBe(0);
    const s3 = JSON.parse(cSync3.out.join('\n')) as {
      created: number;
      updated: number;
      unchanged: number;
    };
    expect(s3).toMatchObject({ created: 0, updated: 1, unchanged: 0 });

    const finalContent = fs.readFileSync(expectedFile, 'utf8');
    expect(finalContent).toContain('Views 55000 · Likes 2300');
    expect(finalContent).toContain('Part 2: Craft matters.');
    expect(finalContent).toContain('my_rating: 5');
    expect(finalContent.endsWith(userNoteBlock)).toBe(true);
  });

  it('draft 支持 --text 与 --file 写入待取队列并提示人工审核', async () => {
    const dataDir = makeTempDir();
    const mdDir = makeTempDir('feedsieve-md-');
    const mdPath = path.join(mdDir, 'article.md');
    fs.writeFileSync(mdPath, '# 长文草稿\n\n只在本地队列里等待人工审核。', 'utf8');

    const c1 = captureCli();
    expect(
      await runCli(['draft', '--text', '一条待审短帖草稿', '--data-dir', dataDir, '--json'], c1.io),
    ).toBe(0);
    const r1 = JSON.parse(c1.out.join('\n')) as {
      ok: boolean;
      draft: { kind: string; text: string };
      notice: string;
    };
    expect(r1.ok).toBe(true);
    expect(r1.draft.kind).toBe('post');
    expect(r1.notice).toContain('绝不自动发布');

    const c2 = captureCli();
    expect(
      await runCli(
        [
          'draft',
          '--file',
          mdPath,
          '--kind',
          'article',
          '--title',
          '本地优先实践',
          '--data-dir',
          dataDir,
          '--json',
        ],
        c2.io,
      ),
    ).toBe(0);
    const r2 = JSON.parse(c2.out.join('\n')) as {
      draft: { kind: string; title: string; text: string };
    };
    expect(r2.draft.kind).toBe('article');
    expect(r2.draft.title).toBe('本地优先实践');
    expect(r2.draft.text).toContain('# 长文草稿');

    const queued = readDraftQueue(dataDir);
    expect(queued).toHaveLength(2);
  });

  it('serve 与可执行入口 bin/feedsieve.mjs 可直接零构建运行', async () => {
    const dataDir = makeTempDir();
    const ac = new AbortController();
    const cServe = captureCli();
    const servePromise = runCli(['serve', '--port', '0', '--data-dir', dataDir, '--json'], {
      ...cServe.io,
      signal: ac.signal,
    });

    // 等待服务输出启动 JSON 后优雅关闭
    await new Promise((resolve) => setTimeout(resolve, 60));
    ac.abort();
    expect(await servePromise).toBe(0);
    const started = JSON.parse(cServe.out[0] ?? '{}') as {
      ok: boolean;
      host: string;
      port: number;
    };
    expect(started.ok).toBe(true);
    expect(started.host).toBe('127.0.0.1');
    expect(started.port).toBeGreaterThan(0);

    // 真实子进程调用 bin/feedsieve.mjs
    const binPath = path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      '../bin/feedsieve.mjs',
    );
    const stdout = execFileSync(
      process.execPath,
      [binPath, 'status', '--data-dir', dataDir, '--json'],
      { encoding: 'utf8' },
    );
    const binStatus = JSON.parse(stdout) as { ok: boolean; paired: boolean };
    expect(binStatus.ok).toBe(true);
    expect(binStatus.paired).toBe(false);
  });

  it('支持以 - 开头的参数值、拦截未知 flag，并校验 --file 普通文件与大小上限', async () => {
    const dataDir = makeTempDir();
    const draftDir = makeTempDir('feedsieve-draft-dir-');

    // 以 - 开头的 --text 参数值
    const cDash = captureCli();
    expect(
      await runCli(['draft', '--text', '- 第一条要点', '--data-dir', dataDir, '--json'], cDash.io),
    ).toBe(0);
    const dashRes = JSON.parse(cDash.out.join('\n')) as { draft: { text: string } };
    expect(dashRes.draft.text).toBe('- 第一条要点');

    // 未知 flag 报错
    const cUnknown = captureCli();
    expect(
      await runCli(['status', '--bogus-flag', '--data-dir', dataDir, '--json'], cUnknown.io),
    ).toBe(1);
    expect(JSON.parse(cUnknown.out.join('\n')).error).toBe('unknown_flag');

    // --file 传目录返回 invalid_draft_file
    const cDir = captureCli();
    expect(
      await runCli(['draft', '--file', draftDir, '--data-dir', dataDir, '--json'], cDir.io),
    ).toBe(1);
    expect(JSON.parse(cDir.out.join('\n')).error).toBe('invalid_draft_file');

    // --file 超大文件返回 draft_file_too_large
    const bigFile = path.join(draftDir, 'huge.md');
    fs.writeFileSync(bigFile, 'a'.repeat(120_000), 'utf8');
    const cBig = captureCli();
    expect(
      await runCli(['draft', '--file', bigFile, '--data-dir', dataDir, '--json'], cBig.io),
    ).toBe(1);
    expect(JSON.parse(cBig.out.join('\n')).error).toBe('draft_file_too_large');
  });
});
