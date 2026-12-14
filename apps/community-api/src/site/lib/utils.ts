import { clsx, type ClassValue } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

/* 识别 @feedsieve/shared/tone-tailwind-v4.css 注册的 Tone UI 语义字号/圆角/阴影类组 */
const toneTwMerge = extendTailwindMerge({
  extend: {
    classGroups: {
      'font-size': [{ text: ['tone-display-sm', 'tone-display-md', 'tone-display-lg'] }],
      rounded: [
        { rounded: ['tone-sm', 'tone-md', 'tone-lg', 'tone-xl', 'tone-pill', 'tone-concentric'] },
      ],
      shadow: [{ shadow: ['tone-xs', 'tone-sm', 'tone-md', 'tone-lg', 'tone-soft', 'tone-focus'] }],
    },
  },
});

export function toneCn(...inputs: ClassValue[]) {
  return toneTwMerge(clsx(inputs));
}

export const cn = toneCn;

/**
 * 头像兜底用的首字母：跳过 handle 开头的 `_`、`.`、emoji 等非字母数字字符
 * （`_exploreai` 不该把下划线当头像字），中文名取第一个汉字，取不到用 `?`。
 */
export function initialOf(name: string): string {
  const visible = name.replace(/^@/, '').trim();
  const match = visible.match(/[\p{L}\p{N}]/u);
  return match ? match[0].toUpperCase() : '?';
}
