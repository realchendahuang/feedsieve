// @vitest-environment happy-dom
import { afterEach, expect, it } from 'vitest';
import { REDESIGN_TWEET_HTML } from '../../../../../fixtures/x/timeline/redesign';
import { createActionSlot } from './action-slot';

afterEach(() => document.body.replaceChildren());

it('does not copy native X engagement/menu markers or duplicate grouped buttons onto injected actions', () => {
  document.body.innerHTML = REDESIGN_TWEET_HTML;
  const group = document.querySelector('[role="group"]')!;
  // Both bookmark and share sit inside the same right-hand flex wrapper on redesigned X.
  group
    .querySelector('[data-engagement-action="bookmark"] button')!
    .insertAdjacentHTML('beforeend', '<svg viewBox="0 0 24 24"><path d="M0 0h1"/></svg>');
  group
    .querySelector('[data-engagement-action="share"]')!
    .insertAdjacentHTML('beforeend', '<svg viewBox="0 0 24 24"><path d="M1 1h2"/></svg>');
  const slot = createActionSlot(group, 'block', 'Block account');
  group.append(slot.root);
  expect(slot.root.tagName).toBe('DIV');
  expect(slot.root.querySelectorAll('button')).toHaveLength(1);
  expect(slot.button.querySelector('.fs-act-ico')).not.toBeNull();
  expect(slot.root.querySelector('[data-engagement-action], [data-slot]')).toBeNull();
  expect(slot.root.hasAttribute('data-engagement-action')).toBe(false);
  expect(slot.root.getAttribute('data-fs-action')).toBe('block');
  expect(group.querySelectorAll('[data-engagement-action="share"]')).toHaveLength(1);
});

it('ignores injected .fs-views slots when cloning a native action button template', () => {
  document.body.innerHTML = `
    <div role="group">
      <div><button data-testid="like"><svg viewBox="0 0 24 24"><path d="M0 0h1"/></svg></button></div>
      <div class="fs-views" data-fs-views="1">
        <button type="button" class="fs-views-btn"><span class="fs-views-ico"><svg viewBox="0 0 24 24"><path d="M1 1"/></svg></span><span class="fs-views-count"></span></button>
      </div>
    </div>`;
  const group = document.querySelector('[role="group"]')!;
  const slot = createActionSlot(group, 'block', 'Block account');
  expect(slot.root.classList.contains('fs-views')).toBe(false);
  expect(slot.root.hasAttribute('data-fs-views')).toBe(false);
  expect(slot.button.classList.contains('fs-views-btn')).toBe(false);
});

it('strips @base-ui/react runtime state attributes and disabled from cloned 2026-12 XDS triggers', () => {
  document.body.innerHTML = `
    <div role="group">
      <div>
        <button data-engagement-action="share" data-slot="xds-menu-trigger" data-open="" data-popup-open="" data-state="open" data-pressed="true" disabled>
          <svg viewBox="0 0 24 24"><path d="M0 0h1"/></svg>
        </button>
      </div>
    </div>`;
  const group = document.querySelector('[role="group"]')!;
  const slot = createActionSlot(group, 'block', 'Block account');
  expect(slot.button.disabled).toBe(false);
  expect(slot.button.hasAttribute('data-open')).toBe(false);
  expect(slot.button.hasAttribute('data-popup-open')).toBe(false);
  expect(slot.button.hasAttribute('data-state')).toBe(false);
  expect(slot.button.hasAttribute('data-pressed')).toBe(false);
});
