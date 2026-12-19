import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const output = resolve('apps/extension/.output/firefox-mv3');
const manifest = JSON.parse(readFileSync(resolve(output, 'manifest.json'), 'utf8'));

assert.equal(manifest.manifest_version, 3);

const gecko = manifest.browser_specific_settings?.gecko;
// 官方 ID；.local 与 .win 都已被第三方占用，官方使用独立的 -official 地址。
assert.equal(gecko?.id, 'feedsieve-official@feedsieve.win');
assert.equal(manifest.homepage_url, 'https://feedsieve.win/');
assert.equal(gecko?.strict_min_version, '140.0');
assert.deepEqual(gecko?.data_collection_permissions?.required, [
  'websiteContent',
  'websiteActivity',
  'personallyIdentifyingInfo',
  'authenticationInfo',
]);
// Android 端侧边栏 / 弹窗未验收，暂不声明 gecko_android。
assert.equal(manifest.browser_specific_settings?.gecko_android, undefined);

// Firefox MV3 用 background.scripts；出现 service_worker 说明构建目标错了。
assert.ok(manifest.background?.scripts?.length > 0, 'background.scripts 为空');
assert.equal(manifest.background?.service_worker, undefined);

// Firefox 没有 sidePanel：权限里不能有，界面走 sidebar_action。
assert.deepEqual(
  [...manifest.permissions].toSorted((a, b) => (a < b ? -1 : a > b ? 1 : 0)),
  ['downloads', 'storage', 'unlimitedStorage'],
);
assert.equal(manifest.permissions.includes('sidePanel'), false);
assert.equal(manifest.side_panel, undefined);
assert.equal(manifest.sidebar_action?.default_panel, 'popup.html');

assert.deepEqual(
  [...manifest.host_permissions].toSorted((a, b) => (a < b ? -1 : a > b ? 1 : 0)),
  ['https://x.com/*'],
);

const bridge = manifest.content_scripts?.find((script) => script.world === 'MAIN');
assert.ok(bridge, 'MAIN world 网络桥缺失');
assert.equal(bridge.run_at, 'document_start');
assert.deepEqual(bridge.matches, ['https://x.com/*']);

for (const file of [
  manifest.action?.default_popup,
  ...manifest.background.scripts,
  ...manifest.content_scripts.flatMap((script) => script.js),
].filter(Boolean)) {
  assert.ok(existsSync(resolve(output, file)), `缺少入口文件：${file}`);
}

console.log('Firefox MV3 manifest and entrypoints verified');
