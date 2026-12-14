// @vitest-environment jsdom
import { render, within } from '@testing-library/svelte';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import RootWidgetStrip from './RootWidgetStrip.svelte';

const { mockState, mockNavigate, mockInit, mockOnPanelReveal, mockSetVisible, mockEnterFocus } =
  vi.hoisted(() => ({
    mockState: {
      enabled: true,
      focusActive: false,
      selectedSlotId: null as string | null,
      selectedItemIndex: -1,
      modifierNumberMode: 'none' as 'none' | 'local' | 'global',
      slots: [
        { id: 'slot-clock', widgetId: 'builtin.clock', size: 'small' as const },
        { id: 'slot-system', widgetId: 'builtin.system', size: 'medium' as const },
      ],
      snapshots: {
        'builtin.clock': {
          template: { kind: 'status' as const, title: '10:30 AM', subtitle: 'Sun, Dec 13' },
          updatedAt: Date.now(),
          isLoading: false,
        },
        'builtin.system': {
          template: {
            kind: 'gauges' as const,
            title: 'System',
            items: [{ id: 'cpu', label: 'CPU', value: 0.25, displayValue: '25%' }],
          },
          updatedAt: Date.now(),
          isLoading: false,
        },
      } as Record<string, any>,
    },
    mockNavigate: vi.fn(),
    mockInit: vi.fn().mockResolvedValue(undefined),
    mockOnPanelReveal: vi.fn(),
    mockSetVisible: vi.fn(),
    mockEnterFocus: vi.fn(),
  }));

vi.mock('../../built-in-features/widgets/widgetService.svelte', () => ({
  widgetService: {
    get enabled() {
      return mockState.enabled;
    },
    get focusActive() {
      return mockState.focusActive;
    },
    get selectedSlotId() {
      return mockState.selectedSlotId;
    },
    get selectedItemIndex() {
      return mockState.selectedItemIndex;
    },
    get modifierNumberMode() {
      return mockState.modifierNumberMode;
    },
    get slots() {
      return mockState.slots;
    },
    get snapshots() {
      return mockState.snapshots;
    },
    getDefinition: (id: string) => ({
      id,
      source: 'builtin',
      title: id === 'builtin.clock' ? 'Clock' : 'System',
      description: '',
      icon: 'calc-time',
      defaultSize: 'small',
      supportedSizes: ['small', 'medium'],
      defaultRefreshSec: 15,
    }),
    init: mockInit,
    onPanelReveal: mockOnPanelReveal,
    setVisible: mockSetVisible,
    enterFocus: mockEnterFocus,
    refreshSlot: vi.fn(),
    moveSlot: vi.fn(),
    resizeSlot: vi.fn(),
    removeSlot: vi.fn(),
  },
}));

vi.mock('../../services/extension/viewManager.svelte', () => ({
  viewManager: {
    navigateToView: mockNavigate,
  },
}));

describe('RootWidgetStrip', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockState.enabled = true;
    mockState.focusActive = false;
    mockState.selectedSlotId = null;
    mockState.selectedItemIndex = -1;
    mockState.modifierNumberMode = 'none';
    mockState.slots = [
      { id: 'slot-clock', widgetId: 'builtin.clock', size: 'small' },
      { id: 'slot-system', widgetId: 'builtin.system', size: 'medium' },
    ];
  });

  it('renders pinned widgets and opens WidgetManagerView when Manage is clicked', () => {
    const { container } = render(RootWidgetStrip);
    expect(within(container).getByText('Widgets')).toBeTruthy();
    expect(within(container).getByText('10:30 AM')).toBeTruthy();
    expect(within(container).getByText('25%')).toBeTruthy();

    within(container).getByText('Manage').click();
    expect(mockNavigate).toHaveBeenCalledWith('widgets/WidgetManagerView');
  });

  it('renders nothing when disabled or no slots configured', () => {
    mockState.enabled = false;
    const { container: c1 } = render(RootWidgetStrip);
    expect(c1.querySelector('.root-widgets-strip')).toBeNull();

    mockState.enabled = true;
    mockState.slots = [];
    const { container: c2 } = render(RootWidgetStrip);
    expect(c2.querySelector('.root-widgets-strip')).toBeNull();
  });

  it('highlights the selected widget, shows global ⌥1..9 hints, and invokes onopenactions on contextmenu', () => {
    mockState.focusActive = true;
    mockState.selectedSlotId = 'slot-clock';
    mockState.modifierNumberMode = 'global';
    const onopenactions = vi.fn();

    const { container } = render(RootWidgetStrip, { props: { onopenactions } });
    const clockCard = container.querySelector('[data-slot-id="slot-clock"]') as HTMLElement;
    expect(clockCard.classList.contains('widget-selected')).toBe(true);
    expect(clockCard.getAttribute('data-selected')).toBe('true');
    expect(container.textContent).toContain('⌥1');
    expect(container.textContent).toContain('Clock widget selected');

    clockCard.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    expect(mockEnterFocus).toHaveBeenCalledWith('slot-clock');
    expect(onopenactions).toHaveBeenCalledWith('slot-clock');
  });
});
