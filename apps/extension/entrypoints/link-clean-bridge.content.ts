import {
  installLinkCleanBridge,
  type LinkCleanBridgeWindow,
} from '../src/lib/platform/link-clean-bridge';

/**
 * 原生「复制链接」单次武装清洗桥（MAIN world）。
 *
 * 与只读网络桥（xhr-bridge）物理隔离：平时不触碰页面任何原生 API，仅在用户点击
 * X 原生菜单项的那一帧临时包裹 `navigator.clipboard.writeText` / 同步 `copy` 事件，
 * 清洗完或同帧结束即刻还原。
 */
export default defineContentScript({
  matches: ['https://x.com/*'],
  world: 'MAIN',
  runAt: 'document_start',
  main() {
    installLinkCleanBridge({
      window: window as unknown as LinkCleanBridgeWindow,
      document,
    });
  },
});
