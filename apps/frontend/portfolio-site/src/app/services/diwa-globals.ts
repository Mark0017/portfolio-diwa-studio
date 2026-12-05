/**
 * Globals installed by the chat widget loader (`embed-loader.js` → `window.Diwa`) and the
 * voice orb loader (`orb-loader.js` → `window.DiwaOrb`). Contract section 5.
 */
export interface DiwaLoaderOptions {
  agentId: string;
  apiUrl: string;
  deployment?: 'embed' | 'orb' | 'portfolio';
  position?: 'bottom-right' | 'bottom-left';
  autoOpen?: boolean;
}

export interface DiwaLoaderApi {
  init(options: DiwaLoaderOptions): Promise<void>;
  open(): void;
  close(): void;
  /** The contract types this as `void`; awaiting it also supports an async implementation. */
  destroy(): void | Promise<void>;
}

declare global {
  interface Window {
    Diwa?: DiwaLoaderApi;
    DiwaOrb?: DiwaLoaderApi;
  }
}
