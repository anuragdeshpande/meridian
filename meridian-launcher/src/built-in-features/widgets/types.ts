import type { WidgetSize } from '../../services/settings/types/AppSettingsType';

export type WidgetTone = 'neutral' | 'success' | 'warning' | 'danger';

export interface WidgetAction {
  label?: string;
  run: () => void | Promise<void>;
}

export interface WidgetStatusTemplate {
  kind: 'status';
  title: string;
  subtitle: string;
  detail?: string;
  icon?: string;
  tone?: WidgetTone;
  primaryAction?: WidgetAction;
}

export interface WidgetListItem {
  id: string;
  title: string;
  subtitle?: string;
  accessory?: string;
  icon?: string;
  onAction?: () => void | Promise<void>;
}

export interface WidgetListTemplate {
  kind: 'list';
  title: string;
  icon?: string;
  layout?: 'rows' | 'columns';
  items: WidgetListItem[];
  emptyText?: string;
  primaryAction?: WidgetAction;
}

export interface WidgetStatsItem {
  id: string;
  label: string;
  value: string;
  sublabel?: string;
  tone?: WidgetTone;
  onAction?: () => void | Promise<void>;
}

export interface WidgetStatsTemplate {
  kind: 'stats';
  title: string;
  icon?: string;
  items: WidgetStatsItem[];
  primaryAction?: WidgetAction;
}

export interface WidgetGaugeItem {
  id: string;
  label: string;
  /** Normalized 0..1 fill ratio. */
  value: number;
  displayValue: string;
  tone?: WidgetTone;
}

export interface WidgetGaugesTemplate {
  kind: 'gauges';
  title: string;
  icon?: string;
  items: WidgetGaugeItem[];
  primaryAction?: WidgetAction;
}

export interface WidgetMediaTemplate {
  kind: 'media';
  title: string;
  artist: string;
  appName?: string;
  isPlaying: boolean;
  hasTrack: boolean;
  onPrevious?: () => void | Promise<void>;
  onTogglePlay?: () => void | Promise<void>;
  onNext?: () => void | Promise<void>;
  primaryAction?: WidgetAction;
}

export interface WidgetActiveTimer {
  id: string;
  label: string;
  remainingSec: number;
  totalSec?: number;
}

export interface WidgetTimerTemplate {
  kind: 'timer';
  title: string;
  activeTimers: WidgetActiveTimer[];
  quickPresets?: Array<{ label: string; seconds: number }>;
  onStartPreset?: (seconds: number, label: string) => void | Promise<void>;
  onCancelTimer?: (timerId: string) => void | Promise<void>;
  primaryAction?: WidgetAction;
}

export interface WidgetChartsTemplate {
  kind: 'charts';
  title: string;
  icon?: string;
  value: string;
  subtitle?: string;
  points: number[];
  primaryAction?: WidgetAction;
}

export type WidgetTemplate =
  | WidgetStatusTemplate
  | WidgetListTemplate
  | WidgetStatsTemplate
  | WidgetGaugesTemplate
  | WidgetMediaTemplate
  | WidgetTimerTemplate
  | WidgetChartsTemplate;

export interface WidgetSnapshot {
  template: WidgetTemplate;
  updatedAt: number;
  isLoading: boolean;
  error?: string;
}

export interface WidgetDefinition {
  id: string;
  source: 'builtin' | 'raycast' | 'archipelago';
  title: string;
  description: string;
  icon: string;
  defaultSize: WidgetSize;
  supportedSizes: WidgetSize[];
  defaultRefreshSec: number;
  fetchSnapshot: () => Promise<WidgetTemplate>;
}
