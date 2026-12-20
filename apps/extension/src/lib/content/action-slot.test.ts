// @vitest-environment happy-dom
import { afterEach, expect, it } from 'vitest';
import { REDESIGN_TWEET_HTML } from '../../../../../fixtures/x/timeline/redesign';
import {
  ACTION_GROUP_CLASS,
  ACTION_SLOT_CSS,
  createActionSlot,
  mountActionSlot,
  removeActionSlotElement,
} from './action-slot';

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
  const slot = createActionSlot(group, 'ai', 'Check AI');
  expect(slot.root.classList.contains('fs-views')).toBe(false);
  expect(slot.root.hasAttribute('data-fs-views')).toBe(false);
  expect(slot.button.classList.contains('fs-views-btn')).toBe(false);
});

it('mounts injected actions into a compact group inside the trailing bookmark+share cluster and cleans empty wrapper', () => {
  document.body.innerHTML = REDESIGN_TWEET_HTML;
  const group = document.querySelector('[role="group"]')!;
  const cluster = group.lastElementChild!;
  cluster
    .querySelector('[data-engagement-action="bookmark"] button')!
    .insertAdjacentHTML('beforeend', '<svg viewBox="0 0 24 24"><path d="M0 0h1"/></svg>');
  cluster
    .querySelector('[data-engagement-action="share"]')!
    .insertAdjacentHTML('beforeend', '<svg viewBox="0 0 24 24"><path d="M1 1h2"/></svg>');

  const dl = createActionSlot(group, 'media-download', 'Download media');
  const tr = createActionSlot(group, 'inline-translate', 'Translate');
  mountActionSlot(group, dl.root);
  mountActionSlot(group, tr.root);

  const ownGroup = cluster.querySelector(`:scope > .${ACTION_GROUP_CLASS}`);
  expect(ownGroup).not.toBeNull();
  expect(ownGroup!.children).toHaveLength(2);
  expect(group.querySelectorAll(`:scope > .${ACTION_GROUP_CLASS}`)).toHaveLength(0);

  removeActionSlotElement(dl.root);
  expect(cluster.querySelector(`:scope > .${ACTION_GROUP_CLASS}`)).not.toBeNull();
  removeActionSlotElement(tr.root);
  expect(cluster.querySelector(`:scope > .${ACTION_GROUP_CLASS}`)).toBeNull();

  expect(ACTION_SLOT_CSS).toContain('[data-fs-action="media-download"]');
  expect(ACTION_SLOT_CSS).toContain('[data-fs-action="thread-unroll"]');
  expect(ACTION_SLOT_CSS).toContain('[data-fs-action="inline-translate"]');
});
