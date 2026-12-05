import { Injectable, OnDestroy } from '@angular/core';

type Handler = (data: { type: string } & Record<string, unknown>, origin: string) => void;

/**
 * postMessage channel between this iframe and its embedding window.
 * Incoming messages are accepted only when they come from `window.parent` *and* from one of
 * the allowed origins; outgoing messages always name an explicit target origin.
 */
@Injectable()
export class ParentBridge implements OnDestroy {
  private allowed: readonly string[] = [];
  private handler: Handler | null = null;

  private readonly listener = (event: MessageEvent) => {
    if (!this.handler || event.source !== window.parent || window.parent === window) return;
    if (!this.allowed.includes(event.origin)) return;
    const data = event.data as unknown;
    if (!data || typeof data !== 'object' || typeof (data as { type?: unknown }).type !== 'string') return;
    this.handler(data as { type: string } & Record<string, unknown>, event.origin);
  };

  /** True when the page runs inside a frame. */
  get framed(): boolean {
    return window.parent !== window;
  }

  listen(allowedOrigins: readonly string[], handler: Handler): void {
    this.allowed = allowedOrigins;
    this.handler = handler;
    window.removeEventListener('message', this.listener);
    window.addEventListener('message', this.listener);
  }

  /** Posts to the parent window; dropped by the browser if the parent is not on `targetOrigin`. */
  post(message: { type: string } & object, targetOrigin: string): void {
    if (!this.framed) return;
    try {
      window.parent.postMessage(message, targetOrigin);
    } catch {
      /* invalid target origin */
    }
  }

  ngOnDestroy(): void {
    window.removeEventListener('message', this.listener);
    this.handler = null;
  }
}
