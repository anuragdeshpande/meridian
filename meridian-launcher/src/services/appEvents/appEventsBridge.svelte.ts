import { createPushBridge } from '../eventPushBridge/createPushBridge';

/** Routes Rust subscription events through the shared worker-aware delivery bridge. */
export const appEventsBridge = createPushBridge(
  'meridian:app-event',
  'meridian:event:app-event:push',
  'appEventsBridge',
);
