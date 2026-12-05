import { DOCUMENT } from '@angular/common';
import { Injectable, inject } from '@angular/core';
import { environment } from '../../environments/environment';
import type { DiwaLoaderApi } from './diwa-globals';

export type LoaderKind = 'chat' | 'voice';

/**
 * Opens the DIWA chat widget or voice orb for an agent. The loader scripts are injected
 * lazily, once, the first time a visitor asks for them, and without data attributes so they
 * do not initialise themselves.
 */
@Injectable({ providedIn: 'root' })
export class DiwaLoader {
  private readonly document = inject(DOCUMENT);
  private readonly scripts = new Map<string, Promise<void>>();
  private readonly active: Record<LoaderKind, string | null> = { chat: null, voice: null };

  /** Opens the chat widget (`window.Diwa`) for `agentId`. Rejects with a readable message. */
  openChat(agentId: string): Promise<void> {
    return this.open('chat', agentId);
  }

  /** Opens the voice orb (`window.DiwaOrb`) for `agentId`. Rejects with a readable message. */
  openVoice(agentId: string): Promise<void> {
    return this.open('voice', agentId);
  }

  private async open(kind: LoaderKind, agentId: string): Promise<void> {
    const url = kind === 'chat' ? environment.embedLoaderUrl : environment.orbLoaderUrl;
    const label = kind === 'chat' ? 'chat widget' : 'voice assistant';
    try {
      await this.loadScript(url);
    } catch {
      throw new Error(`The ${label} could not be loaded. Please try again later.`);
    }
    const win = this.document.defaultView;
    const api: DiwaLoaderApi | undefined = kind === 'chat' ? win?.Diwa : win?.DiwaOrb;
    if (!api) throw new Error(`The ${label} is unavailable right now.`);

    try {
      if (this.active[kind] === agentId) {
        api.open();
        return;
      }
      // Only one widget (and one orb) exists per page: destroy before switching agents.
      await api.destroy();
      this.active[kind] = null;
      await api.init({ agentId, apiUrl: environment.apiUrl, deployment: 'portfolio', autoOpen: true });
      this.active[kind] = agentId;
    } catch {
      this.active[kind] = null;
      throw new Error(`The ${label} could not start. Please try again later.`);
    }
  }

  private loadScript(src: string): Promise<void> {
    const cached = this.scripts.get(src);
    if (cached) return cached;
    const promise = new Promise<void>((resolve, reject) => {
      const script = this.document.createElement('script');
      script.src = src;
      script.async = true;
      script.onload = () => resolve();
      script.onerror = () => {
        script.remove();
        this.scripts.delete(src); // allow a later retry
        reject(new Error(`Failed to load ${src}`));
      };
      this.document.head.appendChild(script);
    });
    this.scripts.set(src, promise);
    return promise;
  }
}
