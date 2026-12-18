// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createComposePreFlight,
  detectComposerIsReply,
  evaluateComposerPreFlight,
  PREFLIGHT_BAR_ATTR,
} from './compose-preflight';

function buildPeakEveningHeatmap(): number[][] {
  return Array.from({ length: 7 }, () =>
    Array.from({ length: 24 }, (_, hour) => (hour >= 19 && hour <= 22 ? 120 : 2)),
  );
}

function mountComposer(options: { reply?: boolean; quote?: boolean } = {}) {
  const wrapper = document.createElement('div');
  wrapper.className = 'composer-wrap';
  wrapper.innerHTML = `
    ${options.reply ? '<div><span>回复 @targetuser</span></div>' : ''}
    <div data-testid="tweetTextarea_0" role="textbox" contenteditable="true"></div>
    ${options.quote ? '<div data-testid="quoteTweet">quoted</div>' : ''}
    <div data-testid="toolBar">
      <button type="button" data-testid="tweetButtonInline">${options.reply ? '回复' : '发帖'}</button>
    </div>
  `;
  document.body.replaceChildren(wrapper);
  const editor = wrapper.querySelector<HTMLElement>('[data-testid="tweetTextarea_0"]')!;
  const submit = wrapper.querySelector<HTMLButtonElement>('[data-testid="tweetButtonInline"]')!;
  return { wrapper, editor, submit };
}

afterEach(() => {
  document.body.replaceChildren();
  vi.useRealTimers();
});

describe('evaluateComposerPreFlight（纯逻辑）', () => {
  it('空草稿或干净原创帖返回 null（严格 0 像素隐藏）', () => {
    expect(evaluateComposerPreFlight({ text: '   ', language: 'zh' })).toBeNull();
    expect(
      evaluateComposerPreFlight({
        text: '刚把本地索引切到了单调时间戳窗口，延迟降了一半。',
        isReply: false,
        language: 'zh',
      }),
    ).toBeNull();
  });

  it('命中外链降权、长回复 0 原创收益、互动诱导词与受众低谷时段', () => {
    const chips = evaluateComposerPreFlight({
      text: '写了一篇完整复盘文章 https://example.com/post ，点赞并转发给更多朋友看看吧！',
      isReply: false,
      scheduledAt: new Date(2026, 11, 18, 4, 0),
      audienceHeatmap: buildPeakEveningHeatmap(),
      language: 'zh',
    });
    expect(chips).not.toBeNull();
    expect(chips?.map((c) => c.code)).toEqual([
      'external_link',
      'engagement_bait',
      'audience_trough',
    ]);
    expect(chips?.[0]?.text).toBe('正文含外链 · 建议放首条评论');

    const longReply = evaluateComposerPreFlight({
      text: '这个方向我上周也完整验证了一轮，核心瓶颈并不在渲染层，而在于冷启动时重复解析历史快照导致的阻塞，拆成增量水合后帧率立刻稳住了，而且内存占用也顺带下降了不少，建议直接做分片懒加载。',
      isReply: true,
      language: 'zh',
    });
    expect(longReply?.map((c) => c.code)).toEqual(['reply_zero_reward']);

    // 日常短回复不误报
    expect(
      evaluateComposerPreFlight({
        text: '同意，这个细节很关键！',
        isReply: true,
        language: 'zh',
      }),
    ).toBeNull();

    // 英文文案映射
    const enChips = evaluateComposerPreFlight({
      text: 'Read my blog at https://example.org/hello',
      isReply: false,
      language: 'en',
    });
    expect(enChips?.[0]?.text).toBe('External link · move to reply');
  });
});

describe('createComposePreFlight（DOM 极简接入）', () => {
  it('零问题时不插入任何节点；命中风险显示 1 行极简标签且绝不阻断发帖；修正后自动移除', async () => {
    vi.useFakeTimers();
    const { wrapper, editor, submit } = mountComposer({ reply: true });
    expect(detectComposerIsReply(editor, wrapper, '/home', '')).toBe(true);

    const preflight = createComposePreFlight({
      getLanguage: () => 'zh',
      getAccount: () => 'me',
      now: () => new Date(2026, 11, 18, 20, 0).getTime(),
      loadStudioData: async () => null,
      watchStudioData: () => () => {},
    });
    preflight.start();

    // 空草稿：0 像素占位，DOM 中无节点
    expect(wrapper.querySelector(`[${PREFLIGHT_BAR_ATTR}]`)).toBeNull();

    // 输入带外链的草稿
    editor.textContent = '详细文档见 https://example.com/guide';
    editor.dispatchEvent(new Event('input', { bubbles: true }));
    await vi.advanceTimersByTimeAsync(200);

    const bar = wrapper.querySelector(`[${PREFLIGHT_BAR_ATTR}]`);
    expect(bar).not.toBeNull();
    expect(bar?.textContent).toContain('正文含外链 · 建议放首条评论');
    // 绝不禁用发帖按钮
    expect(submit.disabled).toBe(false);

    // 删掉外链后自动隐藏（从 DOM 移除）
    editor.textContent = '详细文档我放在首条评论里';
    editor.dispatchEvent(new Event('input', { bubbles: true }));
    await vi.advanceTimersByTimeAsync(200);
    expect(wrapper.querySelector(`[${PREFLIGHT_BAR_ATTR}]`)).toBeNull();

    preflight.stop();
  });

  it('引用原帖框不误判为回复帖', () => {
    const { wrapper, editor } = mountComposer({ reply: true, quote: true });
    expect(detectComposerIsReply(editor, wrapper, '/compose/post', '')).toBe(false);
  });
});
