import React from 'react';
import { useNavigation } from '../navigation';
import { Icon } from './enums';

function renderSlot(name: string, content: unknown): React.ReactNode {
  if (content === null || content === undefined || content === false) return null;
  return React.createElement('rc-slot', { name }, content as React.ReactNode);
}

function createHostComponent(tagName: string, slotProps: string[] = []) {
  const Comp = (props: Record<string, unknown>) => {
    const { children, ...rest } = props;
    const forwardedProps: Record<string, unknown> = {};
    const slots: React.ReactNode[] = [];

    for (const [key, val] of Object.entries(rest)) {
      if (slotProps.includes(key) && React.isValidElement(val)) {
        slots.push(renderSlot(key, val));
      } else {
        forwardedProps[key] = val;
      }
    }

    return React.createElement(tagName, forwardedProps, children as React.ReactNode, ...slots);
  };
  Comp.displayName = tagName;
  return Comp;
}

// ── ActionPanel & Action ──────────────────────────────────────────────────────

const ActionPanelBase = createHostComponent('ActionPanel');
const ActionPanelSection = createHostComponent('ActionPanel.Section');
const ActionPanelSubmenu = createHostComponent('ActionPanel.Submenu');

const ActionBase = createHostComponent('Action');

export const ActionPanel = Object.assign(ActionPanelBase, {
  Section: ActionPanelSection,
  Submenu: ActionPanelSubmenu,
  Item: ActionBase,
});

const ActionOpenInBrowser = (props: Record<string, unknown>) =>
  React.createElement('Action.OpenInBrowser', {
    title: 'Open in Browser',
    icon: Icon.Globe,
    ...props,
  });
const ActionCopyToClipboard = (props: Record<string, unknown>) =>
  React.createElement('Action.CopyToClipboard', {
    title: 'Copy to Clipboard',
    icon: Icon.Clipboard,
    ...props,
  });
const ActionPaste = (props: Record<string, unknown>) =>
  React.createElement('Action.Paste', {
    title: 'Paste',
    icon: Icon.Clipboard,
    ...props,
  });

const ActionPush = (props: Record<string, unknown>) => {
  const { push } = useNavigation();
  const { target, onPush, ...rest } = props;
  return React.createElement('Action.Push', {
    title: 'Open',
    icon: Icon.ArrowRight,
    ...rest,
    onAction: () => {
      if (target !== undefined) {
        push(target as React.ReactNode);
      }
      if (typeof onPush === 'function') {
        onPush();
      }
    },
  });
};

const ActionOpen = createHostComponent('Action.Open');
const ActionOpenWith = createHostComponent('Action.OpenWith');
const ActionShowInFinder = createHostComponent('Action.ShowInFinder');
const ActionTrash = createHostComponent('Action.Trash');
const ActionSubmitForm = createHostComponent('Action.SubmitForm');
const ActionToggleQuickLook = createHostComponent('Action.ToggleQuickLook');
const ActionCreateQuicklink = createHostComponent('Action.CreateQuicklink');
const ActionCreateSnippet = createHostComponent('Action.CreateSnippet');
const ActionPickDateBase = createHostComponent('Action.PickDate');
const ActionPickDate = Object.assign(ActionPickDateBase, {
  Type: {
    Date: 'date',
    DateTime: 'dateTime',
  } as const,
});

export const Action = Object.assign(ActionBase, {
  OpenInBrowser: ActionOpenInBrowser,
  CopyToClipboard: ActionCopyToClipboard,
  Paste: ActionPaste,
  Push: ActionPush,
  Open: ActionOpen,
  OpenWith: ActionOpenWith,
  ShowInFinder: ActionShowInFinder,
  Trash: ActionTrash,
  SubmitForm: ActionSubmitForm,
  ToggleQuickLook: ActionToggleQuickLook,
  CreateQuicklink: ActionCreateQuicklink,
  CreateSnippet: ActionCreateSnippet,
  PickDate: ActionPickDate,
  Style: {
    Regular: 'regular',
    Destructive: 'destructive',
  } as const,
});

// ── Metadata (shared by Detail & List.Item.Detail) ───────────────────────────

const MetadataBase = createHostComponent('Metadata');
const MetadataLabel = createHostComponent('Metadata.Label');
const MetadataLink = createHostComponent('Metadata.Link');
const MetadataSeparator = createHostComponent('Metadata.Separator');
const MetadataTagListBase = createHostComponent('Metadata.TagList');
const MetadataTagListItem = createHostComponent('Metadata.TagList.Item');

const MetadataTagList = Object.assign(MetadataTagListBase, {
  Item: MetadataTagListItem,
});

const Metadata = Object.assign(MetadataBase, {
  Label: MetadataLabel,
  Link: MetadataLink,
  Separator: MetadataSeparator,
  TagList: MetadataTagList,
});

// ── Dropdown (shared by List.Dropdown & Grid.Dropdown) ────────────────────────

const DropdownBase = createHostComponent('Dropdown');
const DropdownSection = createHostComponent('Dropdown.Section');
const DropdownItem = createHostComponent('Dropdown.Item');

const Dropdown = Object.assign(DropdownBase, {
  Section: DropdownSection,
  Item: DropdownItem,
});

// ── List ──────────────────────────────────────────────────────────────────────

const ListBase = createHostComponent('List', ['searchBarAccessory']);
const ListSection = createHostComponent('List.Section');
const ListItemBase = createHostComponent('List.Item', ['actions', 'detail']);
const ListItemDetailBase = createHostComponent('List.Item.Detail', ['metadata']);
const ListEmptyView = createHostComponent('List.EmptyView', ['actions']);

const ListItemDetail = Object.assign(ListItemDetailBase, {
  Metadata,
});

const ListItem = Object.assign(ListItemBase, {
  Detail: ListItemDetail,
});

export const List = Object.assign(ListBase, {
  Section: ListSection,
  Item: ListItem,
  Dropdown,
  EmptyView: ListEmptyView,
});

// ── Grid ──────────────────────────────────────────────────────────────────────

const GridBase = createHostComponent('Grid', ['searchBarAccessory']);
const GridSection = createHostComponent('Grid.Section');
const GridItem = createHostComponent('Grid.Item', ['actions', 'content']);
const GridEmptyView = createHostComponent('Grid.EmptyView', ['actions']);

export const Grid = Object.assign(GridBase, {
  Section: GridSection,
  Item: GridItem,
  Dropdown,
  EmptyView: GridEmptyView,
  Inset: {
    Zero: 'zero',
    Small: 'small',
    Medium: 'medium',
    Large: 'large',
  } as const,
  Fit: {
    Contain: 'contain',
    Fill: 'fill',
  } as const,
});

// ── Detail ────────────────────────────────────────────────────────────────────

const DetailBase = createHostComponent('Detail', ['actions', 'metadata']);

export const Detail = Object.assign(DetailBase, {
  Metadata,
});

// ── Form ──────────────────────────────────────────────────────────────────────

const FormBase = createHostComponent('Form', ['actions']);
const FormTextField = createHostComponent('Form.TextField');
const FormPasswordField = createHostComponent('Form.PasswordField');
const FormTextArea = createHostComponent('Form.TextArea');
const FormCheckbox = createHostComponent('Form.Checkbox');
const FormDatePickerBase = createHostComponent('Form.DatePicker');
const FormDropdownBase = createHostComponent('Form.Dropdown');
const FormDropdownSection = createHostComponent('Form.Dropdown.Section');
const FormDropdownItem = createHostComponent('Form.Dropdown.Item');
const FormTagPickerBase = createHostComponent('Form.TagPicker');
const FormTagPickerItem = createHostComponent('Form.TagPicker.Item');
const FormSeparator = createHostComponent('Form.Separator');
const FormFilePicker = createHostComponent('Form.FilePicker');
const FormDescription = createHostComponent('Form.Description');
const FormLinkAccessory = createHostComponent('Form.LinkAccessory');

const FormDatePicker = Object.assign(FormDatePickerBase, {
  Type: {
    Date: 'date',
    DateTime: 'dateTime',
  } as const,
  isFullDay: (value: Date | null | undefined) => {
    if (!value) return false;
    return value.getHours() === 0 && value.getMinutes() === 0 && value.getSeconds() === 0;
  },
});

const FormDropdown = Object.assign(FormDropdownBase, {
  Section: FormDropdownSection,
  Item: FormDropdownItem,
});

const FormTagPicker = Object.assign(FormTagPickerBase, {
  Item: FormTagPickerItem,
});

export const Form = Object.assign(FormBase, {
  TextField: FormTextField,
  PasswordField: FormPasswordField,
  TextArea: FormTextArea,
  Checkbox: FormCheckbox,
  DatePicker: FormDatePicker,
  Dropdown: FormDropdown,
  TagPicker: FormTagPicker,
  Separator: FormSeparator,
  FilePicker: FormFilePicker,
  Description: FormDescription,
  LinkAccessory: FormLinkAccessory,
  Value: {} as Record<string, unknown>,
});

// ── MenuBarExtra ──────────────────────────────────────────────────────────────

const MenuBarExtraBase = createHostComponent('MenuBarExtra');
const MenuBarExtraItem = createHostComponent('MenuBarExtra.Item');
const MenuBarExtraSection = createHostComponent('MenuBarExtra.Section');
const MenuBarExtraSubmenu = createHostComponent('MenuBarExtra.Submenu');
const MenuBarExtraSeparator = createHostComponent('MenuBarExtra.Separator');

export const MenuBarExtra = Object.assign(MenuBarExtraBase, {
  Item: MenuBarExtraItem,
  Section: MenuBarExtraSection,
  Submenu: MenuBarExtraSubmenu,
  Separator: MenuBarExtraSeparator,
});

// ── Widget (Root Search) ─────────────────────────────────────────────────────

const WidgetStatus = createHostComponent('Widget.Status', ['actions']);
const WidgetListBase = createHostComponent('Widget.List', ['actions']);
const WidgetListItem = createHostComponent('Widget.List.Item', ['actions']);
const WidgetList = Object.assign(WidgetListBase, {
  Item: WidgetListItem,
  Layout: {
    Rows: 'rows',
    Columns: 'columns',
  } as const,
});
const WidgetStatsBase = createHostComponent('Widget.Stats', ['actions']);
const WidgetStatsItem = createHostComponent('Widget.Stats.Item', ['actions']);
const WidgetStats = Object.assign(WidgetStatsBase, {
  Item: WidgetStatsItem,
});
const WidgetGaugesBase = createHostComponent('Widget.Gauges', ['actions']);
const WidgetGaugesItem = createHostComponent('Widget.Gauges.Item', ['actions']);
const WidgetGauges = Object.assign(WidgetGaugesBase, {
  Item: WidgetGaugesItem,
});
const WidgetMedia = createHostComponent('Widget.Media', ['actions']);
const WidgetTimer = createHostComponent('Widget.Timer', ['actions']);
const WidgetChartsBase = createHostComponent('Widget.Charts', ['actions']);
const WidgetChartsItem = createHostComponent('Widget.Charts.Item', ['actions']);
const WidgetCharts = Object.assign(WidgetChartsBase, {
  Item: WidgetChartsItem,
});

export const Widget = {
  Status: WidgetStatus,
  List: WidgetList,
  Stats: WidgetStats,
  Gauges: WidgetGauges,
  Media: WidgetMedia,
  Timer: WidgetTimer,
  Charts: WidgetCharts,
};
