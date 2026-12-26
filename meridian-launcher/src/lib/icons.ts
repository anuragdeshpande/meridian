import { getIconViewBox, ICON_DATA } from 'meridian-sdk/contracts';

/**
 * SVG path data for built-in Meridian icons (Nucleo UI 18px outline + social-media).
 * Re-exported from meridian-sdk — the single source of truth.
 */
export const icons: Record<string, string> = ICON_DATA;
export { getIconViewBox };
