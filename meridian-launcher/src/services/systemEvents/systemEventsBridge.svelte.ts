import { createPushBridge } from '../eventPushBridge/createPushBridge';

/** Routes Rust subscription events through the shared worker-aware delivery bridge. */
export const systemEventsBridge = createPushBridge(
  'meridian:system-event',
  'meridian:event:system-event:push',
  'systemEventsBridge',
);
