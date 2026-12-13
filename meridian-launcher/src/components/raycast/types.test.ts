import { describe, it, expect } from 'vitest';
import {
  extractDropdownOptions,
  flattenActionPanel,
  getCallbackId,
  getSlotNode,
  matchesRaycastFilter,
  raycastShortcutToMeridian,
  type SerializedVNode,
} from './types';

describe('Raycast VNode helpers', () => {
  it('extracts slot nodes and callback IDs', () => {
    const node: SerializedVNode = {
      id: 1,
      type: 'List.Item',
      props: {
        title: 'Commit',
        onSelectionChange: { __cb: 'cb_1' },
      },
      children: [
        {
          id: 2,
          type: 'rc-slot',
          props: { name: 'actions' },
          children: [
            {
              id: 3,
              type: 'ActionPanel',
              props: {},
              children: [
                {
                  id: 4,
                  type: 'Action.CopyToClipboard',
                  props: {
                    content: 'git commit',
                    shortcut: { modifiers: ['cmd', 'shift'], key: 'c' },
                  },
                  children: [],
                },
              ],
            },
          ],
        },
      ],
    };

    expect(getCallbackId(node.props, 'onSelectionChange')).toBe('cb_1');
    expect(getCallbackId(node.props, 'missing')).toBeNull();
    const panel = getSlotNode(node, 'actions');
    expect(panel?.type).toBe('ActionPanel');
    const actions = flattenActionPanel(panel);
    expect(actions).toHaveLength(1);
    expect(actions[0].title).toBe('Copy to Clipboard');
    expect(actions[0].shortcut).toBe('Super+Shift+C');
  });

  it('converts Raycast shortcuts to Meridian chords', () => {
    expect(raycastShortcutToMeridian({ modifiers: ['cmd'], key: 'enter' })).toBe('Super+Enter');
    expect(raycastShortcutToMeridian({ modifiers: ['ctrl', 'opt'], key: 'x' })).toBe('Ctrl+Alt+X');
    expect(raycastShortcutToMeridian(undefined)).toBeUndefined();
  });

  it('extracts Dropdown options across sections', () => {
    const dd: SerializedVNode = {
      id: 10,
      type: 'Dropdown',
      props: { tooltip: 'Scope', defaultValue: 'all', onChange: { __cb: 'cb_9' } },
      children: [
        {
          id: 11,
          type: 'Dropdown.Section',
          props: {},
          children: [
            { id: 12, type: 'Dropdown.Item', props: { title: 'All', value: 'all' }, children: [] },
            {
              id: 13,
              type: 'Dropdown.Item',
              props: { title: 'Open', value: 'open' },
              children: [],
            },
          ],
        },
      ],
    };

    const parsed = extractDropdownOptions(dd);
    expect(parsed?.onChangeCb).toBe('cb_9');
    expect(parsed?.defaultValue).toBe('all');
    expect(parsed?.options).toEqual([
      { value: 'all', title: 'All' },
      { value: 'open', title: 'Open' },
    ]);
  });

  it('matches Raycast filter against title, subtitle, and keywords', () => {
    expect(matchesRaycastFilter('', 'Alpha')).toBe(true);
    expect(matchesRaycastFilter('git', 'Stage Changes', 'git add', ['vcs'])).toBe(true);
    expect(matchesRaycastFilter('vcs', 'Stage Changes', 'git add', ['vcs'])).toBe(true);
    expect(matchesRaycastFilter('nope', 'Stage Changes', 'git add', ['vcs'])).toBe(false);
  });
});
