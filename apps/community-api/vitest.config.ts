import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cloudflareTest } from '@cloudflare/vitest-plugin';
import { defineConfig, defineProject } from 'vitest/config';
import { testDatabaseUrl } from './test/database-url';

const appDir = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig(() => {
  return defineProject({
    plugins: [
      cloudflareTest({
        // 测试入口是纯 Hono 的 api-entry（wrangler.test.jsonc 交换了 main）
        wrangler: { configPath: './wrangler.test.jsonc' },
        miniflare: {
          // 本地 PostgreSQL（docker-compose.yml）的测试库；global-setup 负责建库和跑迁移
          hyperdrives: { HYPERDRIVE: testDatabaseUrl() },
          bindings: {
            FEEDSIEVE_TEST: '1',
            WORKER_ENV: 'test',
            SITE_HOST: 'feedsieve.test',
            INSTALLATION_SALT: 'override-salt-0123456789',
          },
        },
      }),
    ],
    // 站点页组件用了 `@/site/...` 别名（vite.config.ts 里配的），vitest 侧要跟着解析
    resolve: {
      alias: { '@': path.resolve(appDir, 'src') },
    },
    test: {
      globalSetup: ['./test/global-setup.ts'],
      setupFiles: ['./test/reset-database.ts'],
      // 所有测试文件共用一个数据库，每个测试前清表，所以文件之间不能并行
      fileParallelism: false,
      // postgres.js 的 Workers 套接字在连接关闭后还会读一次，抛出无害的 Stream was cancelled；只忽略这一种
      onUnhandledError: (error) => (error?.message === 'Stream was cancelled.' ? false : undefined),
    },
  });
});
