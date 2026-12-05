/**
 * postMessage protocols of the orb iframe.
 * Host page ⇄ widget: docs/api-contract.md §5 with the DIWA_ORB_ prefix.
 * Admin ⇄ playground: §6.
 */
import type { AppearanceSettings } from './agent.interface';
import type { TranscriptRole, VoiceState } from './voice.interface';

/** iframe → host page (the orb-loader verifies origin and source). */
export type WidgetToHostMessage =
  | { type: 'DIWA_ORB_READY'; width: number; height: number }
  | { type: 'DIWA_ORB_RESIZE'; state: 'open' | 'closed'; width: number; height: number }
  | { type: 'DIWA_ORB_TOKEN_REQUEST' };

/** host page → iframe (accepted only from `parentOrigin`). */
export type HostToWidgetMessage =
  | { type: 'DIWA_ORB_TOKEN'; token: string; expiresAt?: string }
  | { type: 'DIWA_ORB_ERROR'; code?: string; message?: string }
  | { type: 'DIWA_ORB_OPEN' }
  | { type: 'DIWA_ORB_CLOSE' };

/** playground → admin. */
export type PlaygroundToAdminMessage =
  | { type: 'DIWA_ORB_PLAYGROUND_READY' }
  | { type: 'DIWA_ORB_STATE'; state: VoiceState }
  | { type: 'DIWA_ORB_TRANSCRIPT'; role: TranscriptRole; text: string; entryId: number };

/**
 * admin → playground (accepted only from environment.adminOrigins).
 * `appearance` is an optional extension: when the admin sends it, the playground orb uses the
 * agent's colours and style instead of the brand defaults.
 */
export interface AdminTokenMessage {
  type: 'DIWA_ORB_ADMIN_TOKEN';
  token: string;
  agentId: string;
  appearance?: Partial<AppearanceSettings>;
}
