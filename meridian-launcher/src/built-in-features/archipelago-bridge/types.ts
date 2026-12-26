export type ActionIntentKind = 'trigger' | 'query' | 'live_tile';
export type ActionIntentTarget = 'macropad' | 'meridian_command' | 'meridian_widget' | 'cli';

export interface IntentWidgetGaugeItem {
  id: string;
  label: string;
  value: number;
  display_value?: string;
  displayValue?: string;
  tone?: 'neutral' | 'success' | 'warning' | 'danger';
}

export interface IntentWidgetStatItem {
  id: string;
  label: string;
  value: string;
  sublabel?: string;
  tone?: 'neutral' | 'success' | 'warning' | 'danger';
}

export interface IntentWidgetListItem {
  id: string;
  title: string;
  subtitle?: string;
  accessory?: string;
  icon?: string;
  copy_text?: string;
  copyText?: string;
}

export type ActionIntentWidgetPayload =
  | {
      kind: 'charts';
      title: string;
      icon?: string;
      value: string;
      subtitle?: string;
      points: number[];
    }
  | { kind: 'gauges'; title: string; icon?: string; items: IntentWidgetGaugeItem[] }
  | { kind: 'stats'; title: string; icon?: string; items: IntentWidgetStatItem[] }
  | {
      kind: 'list';
      title: string;
      icon?: string;
      layout?: 'rows' | 'columns';
      items: IntentWidgetListItem[];
      empty_text?: string;
      emptyText?: string;
    }
  | {
      kind: 'status';
      title: string;
      subtitle: string;
      detail?: string;
      icon?: string;
      tone?: 'neutral' | 'success' | 'warning' | 'danger';
    };

export interface ActionIntentMetricUpdate {
  intent_id?: string;
  intentId?: string;
  title: string;
  value_text?: string;
  valueText?: string;
  subtitle?: string;
  metric_fraction?: number;
  metricFraction?: number;
  sparkline?: number[];
  accent_hex?: string;
  accentHex?: string;
  symbol_name?: string;
  symbolName?: string;
  widget_template?: ActionIntentWidgetPayload;
  widgetTemplate?: ActionIntentWidgetPayload;
}

export interface ExtensionActionIntent {
  id: string;
  title: string;
  subtitle?: string;
  group?: string;
  keywords?: string[];
  icon?: string;
  accent_hex?: string;
  accentHex?: string;
  kind: ActionIntentKind;
  targets: ActionIntentTarget[];
  default_enabled?: boolean;
  defaultEnabled?: boolean;
  default_widget_size?: 'small' | 'medium' | 'large';
  defaultWidgetSize?: 'small' | 'medium' | 'large';
  refresh_hint_secs?: number;
  refreshHintSecs?: number;
}

export interface PublishedActionIntentDTO {
  extensionId: string;
  extensionName: string;
  intent: ExtensionActionIntent;
  latestMetric?: ActionIntentMetricUpdate | null;
}

export interface ArchipelagoIntentsCatalogResponse {
  revision: number;
  meridianDetected: boolean;
  intents: PublishedActionIntentDTO[];
}

export interface ActionIntentResultItem {
  id: string;
  title: string;
  subtitle?: string;
  accessory?: string;
  icon?: string;
  copy_text?: string;
  copyText?: string;
  secondary_action_id?: string;
  secondaryActionId?: string;
  secondary_action_title?: string;
  secondaryActionTitle?: string;
}

export interface ActionIntentResult {
  request_id?: string;
  requestId?: string;
  ok: boolean;
  kind: 'completed' | 'list' | 'metrics' | 'open_uri';
  title?: string;
  message?: string;
  items?: ActionIntentResultItem[];
  widget_template?: ActionIntentWidgetPayload;
  widgetTemplate?: ActionIntentWidgetPayload;
  open_uri?: string;
  openUri?: string;
  error?: string;
}
