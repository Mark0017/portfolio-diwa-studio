import type { WidgetPosition } from '../models/interface/agent.interface';

/** What the loader put in the iframe URL: `/?agentId=…&parentOrigin=…&position=…#token=…`. */
export interface LaunchParams {
  agentId: string | null;
  /** Origin of the host page; the only origin we talk to over postMessage. */
  parentOrigin: string | null;
  /** Session token from the URL fragment (never sent to servers or in Referer). */
  token: string | null;
  /** Position chosen by the loader (options / data-position), overrides the agent's setting. */
  position: WidgetPosition | null;
  /** Running inside a frame whose parent origin is known. */
  embedded: boolean;
}

function validOrigin(value: string | null): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return (url.protocol === 'https:' || url.protocol === 'http:') && url.origin === value ? value : null;
  } catch {
    return null;
  }
}

function read(): LaunchParams {
  const { search, hash, pathname } = window.location;
  const query = new URLSearchParams(search);
  const fragment = new URLSearchParams(hash.replace(/^#/, ''));
  const token = fragment.get('token');

  // Read once, then remove the token from the address bar and history.
  if (token) {
    history.replaceState(history.state, '', pathname + search);
  }

  const agentId = query.get('agentId')?.trim() || null;
  const position = query.get('position');
  const parentOrigin = validOrigin(query.get('parentOrigin'));
  const framed = window.parent !== window;

  return {
    agentId: agentId && agentId.length <= 100 ? agentId : null,
    parentOrigin,
    token: token && token.length < 4096 ? token : null,
    position: position === 'bottom-left' || position === 'bottom-right' ? position : null,
    embedded: framed && !!parentOrigin,
  };
}

/** Captured at module load, before the router touches the URL. */
export const LAUNCH_PARAMS: Readonly<LaunchParams> = Object.freeze(read());
