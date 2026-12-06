import type { VoiceIssue } from '../../shared/models/interface/voice.interface';

const RE_ENABLE_MIC =
  'Select the lock or settings icon next to the address bar, allow the microphone for this site, then start again.';

/** Friendly copy for every server error code and client-side failure. */
const ISSUES: Record<string, Omit<VoiceIssue, 'code'>> = {
  // Server error codes (voice WebSocket §4)
  SESSION_LIMIT: {
    kind: 'ended',
    title: 'Time limit reached',
    detail: 'This conversation reached its time limit. Start a new one to keep talking.',
  },
  SESSION_EXPIRED: {
    kind: 'ended',
    title: 'Session expired',
    detail: 'Your session timed out. Start the conversation again to reconnect.',
  },
  VOICE_DISABLED: {
    kind: 'error',
    title: 'Voice is turned off',
    detail: 'This assistant is not taking voice conversations right now.',
  },
  VOICE_NOT_ALLOWED: {
    kind: 'error',
    title: 'Voice is not available here',
    detail: 'Voice conversations are not enabled for this installation.',
  },
  AGENT_UNAVAILABLE: {
    kind: 'error',
    title: 'Assistant unavailable',
    detail: 'This assistant is not available right now. Please try again later.',
  },
  NOT_FOUND: {
    kind: 'error',
    title: 'Assistant not found',
    detail: 'This assistant no longer exists or could not be loaded.',
  },
  DOMAIN_NOT_ALLOWED: {
    kind: 'error',
    title: 'Not enabled for this site',
    detail: 'This assistant is not enabled for this website.',
  },
  ORIGIN_MISMATCH: {
    kind: 'error',
    title: 'Not enabled for this site',
    detail: 'This session cannot be used from this website.',
  },
  FORBIDDEN: {
    kind: 'error',
    title: 'Not authorised',
    detail: 'This voice session was not authorised. Sign in again and reload the page.',
  },
  UPSTREAM: {
    kind: 'error',
    title: 'Voice service problem',
    detail: 'The voice service had a problem. Please start the conversation again.',
  },
  START_TIMEOUT: {
    kind: 'error',
    title: 'Could not start',
    detail: 'The conversation took too long to start. Check your connection and try again.',
  },
  START_FAILED: {
    kind: 'error',
    title: 'Could not start',
    detail: 'The voice conversation could not be started. Please try again in a moment.',
  },

  // Client-side failures
  PERMISSION_DENIED: {
    kind: 'error',
    title: 'Microphone blocked',
    detail: `Microphone access is blocked for this site. ${RE_ENABLE_MIC}`,
  },
  PERMISSION_DISMISSED: {
    kind: 'error',
    title: 'Microphone needed',
    detail: 'Voice needs your microphone. Start again and choose Allow when your browser asks.',
  },
  NO_MICROPHONE: {
    kind: 'error',
    title: 'No microphone found',
    detail: 'Connect a microphone or headset, then start again.',
  },
  MIC_BUSY: {
    kind: 'error',
    title: 'Microphone unavailable',
    detail: 'Another app may be using your microphone. Close it, then start again.',
  },
  MIC_LOST: {
    kind: 'ended',
    title: 'Microphone disconnected',
    detail: 'The microphone stopped working, so the conversation ended. Reconnect it and start again.',
  },
  INSECURE_CONTEXT: {
    kind: 'error',
    title: 'Secure connection required',
    detail: 'Voice only works on pages served over HTTPS.',
  },
  UNSUPPORTED: {
    kind: 'error',
    title: 'Browser not supported',
    detail: 'This browser cannot stream audio. Use a recent version of Chrome, Edge, Firefox or Safari.',
  },
  AUDIO_FAILED: {
    kind: 'error',
    title: 'Audio could not start',
    detail: 'Your browser could not start audio processing. Reload the page and try again.',
  },
  CONNECT_FAILED: {
    kind: 'error',
    title: 'Could not connect',
    detail: 'The voice service could not be reached, or too many conversations are running. Try again shortly.',
  },
  CONNECTION_LOST: {
    kind: 'ended',
    title: 'Connection lost',
    detail: 'The connection dropped, so the conversation ended. Start again to continue.',
  },
  ENDED: {
    kind: 'ended',
    title: 'Conversation ended',
    detail: 'The conversation ended. Start again whenever you like.',
  },
  TOKEN_UNAVAILABLE: {
    kind: 'error',
    title: 'Could not reconnect',
    detail: 'A new session could not be created. Reload the page and try again.',
  },
};

/** Builds the issue for `code`, falling back to the server's own message for unknown codes. */
export function voiceIssue(code: string, serverMessage?: string): VoiceIssue {
  const known = ISSUES[code];
  if (known) return { code, ...known };
  return {
    code,
    kind: 'error',
    title: 'Something went wrong',
    detail: serverMessage?.trim() || 'The voice conversation stopped unexpectedly. Please try again.',
  };
}

/** Maps close codes from the voice gateway when no error message preceded the close. */
export function issueForClose(code: number, opened: boolean, reason?: string): VoiceIssue {
  switch (code) {
    case 4408:
      return voiceIssue('SESSION_LIMIT');
    case 4403:
      return voiceIssue('FORBIDDEN');
    case 4400:
      return voiceIssue('START_TIMEOUT');
    case 4500:
      return voiceIssue('START_FAILED');
    case 1000:
    case 1001:
      return reason ? { ...voiceIssue('ENDED'), detail: reason } : voiceIssue('ENDED');
    default:
      return voiceIssue(opened ? 'CONNECTION_LOST' : 'CONNECT_FAILED');
  }
}

/** Maps getUserMedia / audio setup failures. */
export async function issueForMediaError(error: unknown): Promise<VoiceIssue> {
  const name = error instanceof DOMException || error instanceof Error ? error.name : '';
  switch (name) {
    case 'NotAllowedError':
    case 'PermissionDeniedError':
    case 'SecurityError':
      return voiceIssue((await micPermission()) === 'prompt' ? 'PERMISSION_DISMISSED' : 'PERMISSION_DENIED');
    case 'NotFoundError':
    case 'DevicesNotFoundError':
    case 'OverconstrainedError':
      return voiceIssue('NO_MICROPHONE');
    case 'NotReadableError':
    case 'TrackStartError':
    case 'AbortError':
      return voiceIssue('MIC_BUSY');
    default:
      return voiceIssue('AUDIO_FAILED');
  }
}

/** Code of the first missing browser capability, or null when voice can work here. */
export function unsupportedReason(): string | null {
  if (typeof window === 'undefined') return 'UNSUPPORTED';
  if (!window.isSecureContext) return 'INSECURE_CONTEXT';
  if (!navigator.mediaDevices?.getUserMedia) return 'UNSUPPORTED';
  if (typeof WebSocket === 'undefined' || typeof AudioContext === 'undefined') return 'UNSUPPORTED';
  if (typeof AudioWorkletNode === 'undefined') return 'UNSUPPORTED';
  return null;
}

/** Current microphone permission, when the browser exposes it. */
export async function micPermission(): Promise<PermissionState | 'unknown'> {
  try {
    const status = await navigator.permissions.query({ name: 'microphone' as PermissionName });
    return status.state;
  } catch {
    return 'unknown';
  }
}
