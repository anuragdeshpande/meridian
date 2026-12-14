import { invokeSafe } from './invokeSafe';

export interface SystemMetricsSnapshot {
  cpuPercent: number;
  memoryUsedGb: number;
  memoryTotalGb: number;
  memoryPercent: number;
  batteryPercent: number | null;
  batteryCharging: boolean | null;
}

export interface RaycastAvailableWidget {
  extensionId: string;
  extensionTitle: string;
  widgetName: string;
  title: string;
  description: string;
  icon: string | null;
  intervalSecs: number | null;
}

export async function getSystemMetricsSnapshot(): Promise<SystemMetricsSnapshot> {
  return invokeSafe<SystemMetricsSnapshot>('widgets_get_system_snapshot');
}

export async function listRaycastWidgets(): Promise<RaycastAvailableWidget[]> {
  return invokeSafe<RaycastAvailableWidget[]>('raycast_list_widgets');
}
