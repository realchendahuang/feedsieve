import React from 'react';
import { toast } from 'sonner';

/** 防抖值：搜索输入避免逐键发请求导致竞态或闪烁。 */
export function useDebouncedValue<T>(value: T, delayMs = 240): T {
  const [debounced, setDebounced] = React.useState(value);
  React.useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delayMs);
    return () => window.clearTimeout(timer);
  }, [value, delayMs]);
  return debounced;
}

/** 页面有未保存草稿时拦截浏览器刷新/关闭。 */
export function useBeforeUnload(dirty: boolean): void {
  React.useEffect(() => {
    if (!dirty) return;
    const handler = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [dirty]);
}

/** 同步标签页标题，方便多开维护标签页区分当前视图。 */
export function useDocumentTitle(title: string): void {
  React.useEffect(() => {
    document.title = title ? `${title} · FeedSieve 维护后台` : 'FeedSieve 维护后台';
  }, [title]);
}

/** 复制文本到剪贴板并弹出瞬时反馈。 */
export async function copyToClipboard(text: string, label?: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(label ? `已复制 ${label}` : '已复制');
    return true;
  } catch {
    toast.error('复制失败');
    return false;
  }
}
