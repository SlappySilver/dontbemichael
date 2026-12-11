// `ws` ships no types here and @types/ws is not installed: only what phoneRelay.ts uses.
declare module 'ws' {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  export const WebSocket: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  export type WebSocket = any;
}
