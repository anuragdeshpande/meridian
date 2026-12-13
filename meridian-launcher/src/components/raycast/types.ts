export interface CallbackRef {
  __cb: string;
}

export interface SerializedVNode {
  id: number;
  type: string;
  props: Record<string, unknown>;
  children: SerializedVNode[];
}

export function isCallbackRef(val: unknown): val is CallbackRef {
  return (
    typeof val === 'object' &&
    val !== null &&
    '__cb' in val &&
    typeof (val as CallbackRef).__cb === 'string'
  );
}

export function getCallbackId(props: Record<string, unknown>, key: string): string | null {
  const val = props[key];
  return isCallbackRef(val) ? val.__cb : null;
}

export function getSlotNode(node: SerializedVNode, slotName: string): SerializedVNode | null {
  for (const child of node.children) {
    if (child.type === 'rc-slot' && child.props.name === slotName) {
      return child.children[0] ?? null;
    }
  }
  return null;
}

export function getTextContent(node: SerializedVNode): string {
  if (node.type === '__text__') {
    return typeof node.props.text === 'string' ? node.props.text : '';
  }
  return node.children.map(getTextContent).join('');
}

export function raycastShortcutToMeridian(shortcut: unknown): string | undefined {
  if (!shortcut || typeof shortcut !== 'object') return undefined;
  const s = shortcut as { modifiers?: unknown; key?: unknown };
  if (typeof s.key !== 'string' || !s.key) return undefined;
  const mods = Array.isArray(s.modifiers)
    ? s.modifiers.map((m) => {
        switch (String(m).toLowerCase()) {
          case 'cmd':
          case 'command':
            return 'Super';
          case 'ctrl':
          case 'control':
            return 'Ctrl';
          case 'opt':
          case 'alt':
          case 'option':
            return 'Alt';
          case 'shift':
            return 'Shift';
          default:
            return String(m);
        }
      })
    : [];
  const keyMap: Record<string, string> = {
    return: 'Enter',
    enter: 'Enter',
    arrowup: 'ArrowUp',
    arrowdown: 'ArrowDown',
    arrowleft: 'ArrowLeft',
    arrowright: 'ArrowRight',
    tab: 'Tab',
    backspace: 'Backspace',
    delete: 'Delete',
    escape: 'Escape',
    space: 'Space',
  };
  const normKey = keyMap[s.key.toLowerCase()] ?? (s.key.length === 1 ? s.key.toUpperCase() : s.key);
  return [...mods, normKey].join('+');
}

export interface FlattenedAction {
  id: string;
  title: string;
  icon?: unknown;
  shortcut?: string;
  style?: 'regular' | 'destructive';
  type: string;
  props: Record<string, unknown>;
  section?: string;
}

export function flattenActionPanel(panelNode: SerializedVNode | null): FlattenedAction[] {
  if (!panelNode) return [];
  const out: FlattenedAction[] = [];

  const visit = (nodes: SerializedVNode[], section?: string) => {
    for (const node of nodes) {
      if (node.type === 'ActionPanel.Section') {
        const title = typeof node.props.title === 'string' ? node.props.title : section;
        visit(node.children, title);
      } else if (node.type === 'ActionPanel.Submenu') {
        // Flatten submenu items under a prefixed section so every action stays accessible
        const subTitle = typeof node.props.title === 'string' ? node.props.title : section;
        visit(node.children, subTitle);
      } else if (node.type === 'Action' || node.type.startsWith('Action.')) {
        const title =
          typeof node.props.title === 'string' && node.props.title.length > 0
            ? node.props.title
            : defaultTitleForActionType(node.type);
        out.push({
          id: `rc_act_${node.id}`,
          title,
          icon: node.props.icon,
          shortcut: raycastShortcutToMeridian(node.props.shortcut),
          style: node.props.style === 'destructive' ? 'destructive' : 'regular',
          type: node.type,
          props: node.props,
          section,
        });
      }
    }
  };

  visit(panelNode.children);
  return out;
}

function defaultTitleForActionType(type: string): string {
  switch (type) {
    case 'Action.OpenInBrowser':
      return 'Open in Browser';
    case 'Action.CopyToClipboard':
      return 'Copy to Clipboard';
    case 'Action.Paste':
      return 'Paste';
    case 'Action.Push':
      return 'Open';
    case 'Action.Open':
      return 'Open';
    case 'Action.OpenWith':
      return 'Open With';
    case 'Action.ShowInFinder':
      return 'Show in Finder';
    case 'Action.Trash':
      return 'Move to Trash';
    case 'Action.SubmitForm':
      return 'Submit';
    case 'Action.ToggleQuickLook':
      return 'Toggle Quick Look';
    default:
      return 'Action';
  }
}

export function extractDropdownOptions(dropdownNode: SerializedVNode | null): {
  defaultValue?: string;
  value?: string;
  tooltip?: string;
  onChangeCb: string | null;
  options: Array<{ value: string; title: string }>;
} | null {
  if (!dropdownNode) return null;
  const options: Array<{ value: string; title: string }> = [];
  const visit = (nodes: SerializedVNode[]) => {
    for (const n of nodes) {
      if (n.type === 'Dropdown.Item' || n.type === 'Form.Dropdown.Item') {
        const value = typeof n.props.value === 'string' ? n.props.value : '';
        const title = typeof n.props.title === 'string' ? n.props.title : value;
        options.push({ value, title });
      } else if (n.type === 'Dropdown.Section' || n.type === 'Form.Dropdown.Section') {
        visit(n.children);
      }
    }
  };
  visit(dropdownNode.children);
  if (options.length === 0) return null;
  return {
    defaultValue:
      typeof dropdownNode.props.defaultValue === 'string'
        ? dropdownNode.props.defaultValue
        : undefined,
    value: typeof dropdownNode.props.value === 'string' ? dropdownNode.props.value : undefined,
    tooltip:
      typeof dropdownNode.props.tooltip === 'string' ? dropdownNode.props.tooltip : undefined,
    onChangeCb: getCallbackId(dropdownNode.props, 'onChange'),
    options,
  };
}

export function matchesRaycastFilter(
  query: string,
  title: string,
  subtitle?: string,
  keywords?: unknown,
): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  if (title.toLowerCase().includes(q)) return true;
  if (subtitle && subtitle.toLowerCase().includes(q)) return true;
  if (Array.isArray(keywords)) {
    for (const k of keywords) {
      if (typeof k === 'string' && k.toLowerCase().includes(q)) return true;
    }
  }
  return false;
}
