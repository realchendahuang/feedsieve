#!/usr/bin/env node
/**
 * `feedsieve` CLI 可执行入口（零外部依赖，依赖 Node >= 22 原生 TypeScript 支持）。
 * 注册轻量 ESM 钩子以兼容仓库内的无后缀 `.ts` 相对导入。
 */
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

registerHooks({
  resolve(specifier, context, nextResolve) {
    try {
      return nextResolve(specifier, context);
    } catch (error) {
      const isRelative = specifier.startsWith('./') || specifier.startsWith('../');
      if (!isRelative || !context.parentURL) {
        throw error;
      }
      const parentDir = path.dirname(fileURLToPath(context.parentURL));
      const candidates = [
        path.resolve(parentDir, `${specifier}.ts`),
        path.resolve(parentDir, specifier, 'index.ts'),
      ];
      for (const candidate of candidates) {
        if (fs.existsSync(candidate)) {
          return nextResolve(pathToFileURL(candidate).href, context);
        }
      }
      throw error;
    }
  },
});

const { runCli } = await import('../src/cli.ts');
const exitCode = await runCli(process.argv.slice(2));
if (exitCode !== 0) {
  process.exitCode = exitCode;
}
