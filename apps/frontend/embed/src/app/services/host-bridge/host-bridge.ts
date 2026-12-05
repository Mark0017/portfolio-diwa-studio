import { Injectable, OnDestroy } from '@angular/core';
import { Subject } from 'rxjs';
import type { ChildMessage, HostCommand, ParentMessage } from '../../shared/models/interface/embed-message.interface';
import { LAUNCH_PARAMS } from '../../shared/utils/launch-params';
import { ApiError } from '../widget-api/api-error';

export interface IssuedToken {
  token: string;
  expiresAt: string | null;
}

const TOKEN_TIMEOUT_MS = 15_000;

/**
 * postMessage channel to the loader on the host page (contract §5).
 * Talks only to `parentOrigin` and accepts messages only from the parent window at that origin.
 */
@Injectable({ providedIn: 'root' })
export class HostBridge implements OnDestroy {
  readonly embedded = LAUNCH_PARAMS.embedded;
  private readonly parentOrigin = LAUNCH_PARAMS.parentOrigin;

  /** DIWA_OPEN / DIWA_CLOSE from the host page (`Diwa.open()`, `Diwa.close()`, autoOpen). */
  readonly commands = new Subject<HostCommand>();

  private pendingToken: Promise<IssuedToken> | null = null;
  private settleToken: ((result: IssuedToken | ApiError) => void) | null = null;

  constructor() {
    if (this.embedded) window.addEventListener('message', this.onMessage);
  }

  ngOnDestroy(): void {
    window.removeEventListener('message', this.onMessage);
    this.commands.complete();
  }

  post(message: ChildMessage): void {
    if (!this.embedded || !this.parentOrigin) return;
    window.parent.postMessage(message, this.parentOrigin);
  }

  /** Asks the loader to create a fresh session (DIWA_TOKEN_REQUEST → DIWA_TOKEN | DIWA_ERROR). */
  requestToken(): Promise<IssuedToken> {
    if (!this.embedded) {
      return Promise.reject(new ApiError('session', 'This chat needs to be reopened from the website.', 401, 'SESSION_EXPIRED'));
    }
    if (!this.pendingToken) {
      this.pendingToken = new Promise<IssuedToken>((resolve, reject) => {
        const timer = setTimeout(
          () => settle(new ApiError('session', 'The website did not renew the chat session.', 401, 'SESSION_EXPIRED')),
          TOKEN_TIMEOUT_MS,
        );
        const settle = (result: IssuedToken | ApiError) => {
          clearTimeout(timer);
          this.pendingToken = null;
          this.settleToken = null;
          if (result instanceof ApiError) reject(result);
          else resolve(result);
        };
        this.settleToken = settle;
        this.post({ type: 'DIWA_TOKEN_REQUEST' });
      });
    }
    return this.pendingToken;
  }

  private readonly onMessage = (event: MessageEvent): void => {
    if (event.origin !== this.parentOrigin || event.source !== window.parent) return;
    const data = event.data as Partial<ParentMessage> & Record<string, unknown>;
    if (!data || typeof data !== 'object' || typeof data.type !== 'string') return;

    switch (data.type) {
      case 'DIWA_OPEN':
        this.commands.next('open');
        break;
      case 'DIWA_CLOSE':
        this.commands.next('close');
        break;
      case 'DIWA_TOKEN':
        if (typeof data['token'] === 'string' && data['token']) {
          const expiresAt = typeof data['expiresAt'] === 'string' ? data['expiresAt'] : null;
          this.settleToken?.({ token: data['token'], expiresAt });
        }
        break;
      case 'DIWA_ERROR': {
        const code = typeof data['code'] === 'string' ? data['code'] : 'SESSION_FAILED';
        const message = typeof data['message'] === 'string' ? data['message'] : 'The chat session could not be renewed.';
        this.settleToken?.(ApiError.fromBody(0, { code, message }));
        break;
      }
    }
  };
}
