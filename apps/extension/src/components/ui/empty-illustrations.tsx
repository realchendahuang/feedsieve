import * as React from 'react';
import { cn } from './cn';

export type EmptyIllustrationKind =
  | 'filter'
  | 'shield'
  | 'keywords'
  | 'mute'
  | 'schedule'
  | 'studio'
  | 'profile'
  | 'search'
  | 'offline'
  | 'inbox'
  | 'backup';

export interface ToneEmptyIllustrationProps extends Omit<
  React.SVGProps<SVGSVGElement>,
  'children'
> {
  kind: EmptyIllustrationKind;
  size?: number;
}

function renderArtwork(kind: EmptyIllustrationKind): React.ReactNode {
  switch (kind) {
    case 'filter':
      return (
        <>
          <circle cx="22" cy="22" r="19" fill="var(--tone-bg-muted)" fillOpacity="0.6" />
          <path d="M12.5 14.5h19l-6.8 8.2v5.8l-5.4 2.4v-8.2l-6.8-8.2Z" />
          <path d="M16 14.5h12" strokeOpacity="0.35" />
          <circle
            cx="29.5"
            cy="29.5"
            r="3.5"
            fill="var(--tone-accent-soft)"
            stroke="var(--tone-accent)"
          />
          <circle cx="29.5" cy="29.5" r="1" fill="var(--tone-accent)" stroke="none" />
        </>
      );
    case 'shield':
      return (
        <>
          <circle cx="22" cy="22" r="19" fill="var(--tone-bg-muted)" fillOpacity="0.6" />
          <path d="M22 11.5 13.5 15v6.4c0 5.4 3.5 9.6 8.5 11.6 5-2 8.5-6.2 8.5-11.6V15L22 11.5Z" />
          <circle cx="22" cy="22" r="4.5" fill="var(--tone-accent-soft)" stroke="none" />
          <path d="m18.8 22.1 2.2 2.2 4.4-4.6" stroke="var(--tone-accent)" />
        </>
      );
    case 'keywords':
      return (
        <>
          <circle cx="22" cy="22" r="19" fill="var(--tone-bg-muted)" fillOpacity="0.6" />
          <rect x="11.5" y="14.5" width="21" height="15" rx="4" />
          <path d="M16.5 19.5h7.5" />
          <path d="M16.5 24.5h11" strokeOpacity="0.5" />
          <circle
            cx="28"
            cy="19.5"
            r="2.2"
            fill="var(--tone-accent-soft)"
            stroke="var(--tone-accent)"
          />
        </>
      );
    case 'mute':
      return (
        <>
          <circle cx="22" cy="22" r="19" fill="var(--tone-bg-muted)" fillOpacity="0.6" />
          <path d="M13 19.2h3.6l5.4-4.4v14.4l-5.4-4.4H13a1.2 1.2 0 0 1-1.2-1.2v-3.2a1.2 1.2 0 0 1 1.2-1.2Z" />
          <path d="M26.5 18.8 31.5 25.2" stroke="var(--tone-accent)" />
          <path d="M31.5 18.8 26.5 25.2" stroke="var(--tone-accent)" />
          <circle
            cx="29"
            cy="22"
            r="5"
            fill="var(--tone-accent-soft)"
            stroke="none"
            opacity="0.55"
          />
        </>
      );
    case 'schedule':
      return (
        <>
          <circle cx="22" cy="22" r="19" fill="var(--tone-bg-muted)" fillOpacity="0.6" />
          <circle cx="22" cy="22" r="10" />
          <path d="M22 14.5v1.3M22 28.2v1.3M14.5 22h1.3M28.2 22h1.3" strokeOpacity="0.35" />
          <path d="M22 17.5V22l3.4 2" />
          <circle
            cx="22"
            cy="22"
            r="1.8"
            fill="var(--tone-accent-soft)"
            stroke="var(--tone-accent)"
          />
        </>
      );
    case 'studio':
      return (
        <>
          <circle cx="22" cy="22" r="19" fill="var(--tone-bg-muted)" fillOpacity="0.6" />
          <path d="M12.5 30h19" strokeOpacity="0.45" />
          <path d="M15.5 30v-5.5" />
          <path d="M22 30v-9.5" />
          <path d="M28.5 30V16.5" />
          <path d="m14.5 21 6.5-4.5 7.5-3.2" strokeOpacity="0.5" />
          <circle
            cx="28.5"
            cy="13.3"
            r="2.4"
            fill="var(--tone-accent-soft)"
            stroke="var(--tone-accent)"
          />
        </>
      );
    case 'profile':
      return (
        <>
          <circle cx="22" cy="22" r="19" fill="var(--tone-bg-muted)" fillOpacity="0.6" />
          <circle cx="22" cy="17.5" r="4.2" />
          <path d="M14.2 30.2a8.2 8.2 0 0 1 15.6 0" />
          <circle
            cx="30"
            cy="14.5"
            r="2.4"
            fill="var(--tone-accent-soft)"
            stroke="var(--tone-accent)"
          />
        </>
      );
    case 'search':
      return (
        <>
          <circle cx="22" cy="22" r="19" fill="var(--tone-bg-muted)" fillOpacity="0.6" />
          <circle cx="20.5" cy="20.5" r="7.2" fill="var(--tone-accent-soft)" fillOpacity="0.45" />
          <path d="M17.2 18.2a4.3 4.3 0 0 1 4.5-1.2" stroke="var(--tone-accent)" />
          <path d="m25.8 25.8 5.2 5.2" />
        </>
      );
    case 'offline':
      return (
        <>
          <circle cx="22" cy="22" r="19" fill="var(--tone-bg-muted)" fillOpacity="0.6" />
          <path d="M13.5 19.2a12.8 12.8 0 0 1 11.4-3.3" />
          <path d="M16.8 23.2a7.6 7.6 0 0 1 4.8-1.8" />
          <path d="M27.6 21.8a7.8 7.8 0 0 1 1.7 1.4" strokeOpacity="0.45" />
          <circle cx="22" cy="27.5" r="1.5" fill="var(--tone-accent)" stroke="none" />
          <path d="m14.5 14.5 15 15" stroke="var(--tone-accent)" />
        </>
      );
    case 'inbox':
      return (
        <>
          <circle cx="22" cy="22" r="19" fill="var(--tone-bg-muted)" fillOpacity="0.6" />
          <path d="M12.5 23.5h5.2l1.8 2.8h5l1.8-2.8h5.2" />
          <path d="M14.3 15.5h15.4l1.8 8v5a2 2 0 0 1-2 2h-15a2 2 0 0 1-2-2v-5l1.8-8Z" />
          <circle
            cx="22"
            cy="19.5"
            r="2.2"
            fill="var(--tone-accent-soft)"
            stroke="var(--tone-accent)"
          />
        </>
      );
    case 'backup':
      return (
        <>
          <circle cx="22" cy="22" r="19" fill="var(--tone-bg-muted)" fillOpacity="0.6" />
          <ellipse cx="22" cy="15" rx="7.5" ry="2.8" />
          <path d="M14.5 15v10.5c0 1.5 3.4 2.8 7.5 2.8 1.5 0 2.9-.2 4.1-.5" />
          <path d="M29.5 15v5.8" />
          <path d="M14.5 20.2c0 1.5 3.4 2.8 7.5 2.8 1.5 0 2.8-.2 4-.5" strokeOpacity="0.45" />
          <circle
            cx="28.5"
            cy="27.5"
            r="4.2"
            fill="var(--tone-accent-soft)"
            stroke="var(--tone-accent)"
          />
          <path d="M28.5 25.5v4M26.8 27.2l1.7-1.7 1.7 1.7" stroke="var(--tone-accent)" />
        </>
      );
  }
}

/**
 * Tone UI 1.5px 光学线稿空态徽章（44×44）：
 * 纯几何矢量线条 + 单点 `--tone-accent` 提气，明暗双模自适应通透。
 */
export function ToneEmptyIllustration({
  kind,
  size = 44,
  className,
  ...props
}: ToneEmptyIllustrationProps) {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      data-slot="empty-illustration"
      data-kind={kind}
      width={size}
      height={size}
      viewBox="0 0 44 44"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cn('tone-empty-illustration shrink-0 text-[var(--tone-ink-muted)]', className)}
      {...props}
    >
      {renderArtwork(kind)}
    </svg>
  );
}

export { ToneEmptyIllustration as EmptyIllustration };
