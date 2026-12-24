import type { Run } from 'meridian-sdk/contracts';
import { formatElapsed } from '../../components/run/runningSectionLogic';

const ERROR_MESSAGE_MAX = 60;
const RAW_REQWEST_URL_RE = /error sending request for url \((https?:\/\/([^/)\s]+)[^)]*)\)/i;

/**
 * Clean up raw transport error strings (such as reqwest's opaque
 * `"error sending request for url (https://host/...)"`), collapse whitespace,
 * and optionally truncate with an ellipsis.
 */
export function formatRunErrorSummary(
  raw: string | null | undefined,
  maxLen: number = ERROR_MESSAGE_MAX,
): string {
  const collapsed = (raw ?? '').replace(/\s+/g, ' ').trim();
  if (!collapsed) return 'unknown error';
  const match = RAW_REQWEST_URL_RE.exec(collapsed);
  const cleaned = match ? `Connection error (${match[2]})` : collapsed;
  if (cleaned.length <= maxLen) return cleaned;
  return `${cleaned.slice(0, Math.max(1, maxLen - 1))}…`;
}

/**
 * Produce a subtitle string for a run list item. Examples:
 *   "Running · 12s"
 *   "Succeeded · 5s"
 *   "Failed · exit code 1"
 *   "Cancelled"
 */
export function formatRunSubtitle(run: Run): string {
  switch (run.status) {
    case 'running':
    case 'pending': {
      const elapsed = formatElapsed(Date.now() - run.startedAt);
      return `Running · ${elapsed}`;
    }
    case 'succeeded': {
      const duration = run.endedAt ? formatElapsed(run.endedAt - run.startedAt) : '';
      return duration ? `Succeeded · ${duration}` : 'Succeeded';
    }
    case 'failed': {
      return `Failed · ${formatRunErrorSummary(run.errorMessage)}`;
    }
    case 'cancelled':
      return 'Cancelled';
  }
}
