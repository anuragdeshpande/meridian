// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/svelte';

const mockDispatchEvent = vi.fn().mockResolvedValue(undefined);
const mockGetAccessory = vi.fn().mockResolvedValue(null);
const mockSetAccessory = vi.fn().mockResolvedValue(true);

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(async (cmd: string) => {
    if (cmd === 'searchbar_accessory_get') return mockGetAccessory();
    if (cmd === 'searchbar_accessory_set') return mockSetAccessory();
    return null;
  }),
}));

vi.mock('../../services/raycast/raycastExtensionService.svelte', () => ({
  raycastExtensionService: {
    dispatchEvent: (...args: unknown[]) => mockDispatchEvent(...args),
  },
}));

import RaycastListView from './RaycastListView.svelte';
import { searchBarAccessoryService } from '../../services/search/searchBarAccessoryService.svelte';
import { searchStores } from '../../services/search/stores/search.svelte';
import type { SerializedVNode } from './types';

describe('RaycastListView', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    searchBarAccessoryService.clear();
    searchStores.query = '';
  });

  it('renders a List with sections, items, and a searchBarAccessory dropdown without an effect loop', async () => {
    const node: SerializedVNode = {
      id: 309,
      type: 'List',
      props: { isLoading: false },
      children: [
        {
          id: 1,
          type: 'List.EmptyView',
          props: { title: 'No Results', icon: 'noview.png' },
          children: [],
        },
        {
          id: 2,
          type: 'rc-slot',
          props: { name: 'searchBarAccessory' },
          children: [
            {
              id: 3,
              type: 'Dropdown',
              props: {
                tooltip: 'Sort By',
                defaultValue: 'title',
                onChange: { __cb: 'cb_sort' },
              },
              children: [
                {
                  id: 4,
                  type: 'Dropdown.Item',
                  props: { title: 'Title', value: 'title' },
                  children: [],
                },
                {
                  id: 5,
                  type: 'Dropdown.Item',
                  props: { title: 'Updated', value: 'updated' },
                  children: [],
                },
              ],
            },
          ],
        },
        {
          id: 302,
          type: 'List.Section',
          props: { title: 'Installed Extensions', subtitle: '2' },
          children: [
            {
              id: 13,
              type: 'List.Item',
              props: {
                icon: '/Users/example/.config/raycast/extensions/ext1/assets/icon.png',
                title: '1Password',
                accessories: [{ tag: 'khasbilegt' }],
              },
              children: [
                {
                  id: 12,
                  type: 'rc-slot',
                  props: { name: 'actions' },
                  children: [
                    {
                      id: 11,
                      type: 'ActionPanel',
                      props: {},
                      children: [
                        {
                          id: 10,
                          type: 'Action',
                          props: { title: 'Launch Extension', onAction: { __cb: 'cb_1' } },
                          children: [],
                        },
                      ],
                    },
                  ],
                },
              ],
            },
            {
              id: 25,
              type: 'List.Item',
              props: {
                icon: 'amazon-logo.png',
                title: 'Amazon Search',
                accessories: [{ tag: 'xilopaint' }],
              },
              children: [],
            },
          ],
        },
      ],
    };

    render(RaycastListView, {
      props: {
        node,
        extensionId: 'raycast.pernielsentikaer.installed-extensions',
        commandName: 'index',
      },
    });

    expect(screen.getByText('1Password')).toBeTruthy();
    expect(screen.getByText('Amazon Search')).toBeTruthy();
    expect(searchBarAccessoryService.active?.options).toHaveLength(2);
    // Initial mount must not loop or fire spurious onChange callbacks
    expect(mockDispatchEvent).not.toHaveBeenCalled();

    // Real user selection should still fire onChange once
    await searchBarAccessoryService.setSelected(
      'raycast.pernielsentikaer.installed-extensions',
      'index',
      'updated',
    );
    expect(mockDispatchEvent).toHaveBeenCalledTimes(1);
    expect(mockDispatchEvent).toHaveBeenCalledWith('cb_sort', ['updated']);
  });
});
