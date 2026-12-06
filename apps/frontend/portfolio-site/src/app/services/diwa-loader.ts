import { DOCUMENT } from '@angular/common';
import { Injectable, inject } from '@angular/core';
import { environment } from '../../environments/environment';

/**
 * Runs the DIWA widget on the portfolio: one launcher, with chat and (when the agent has it)
 * voice in the same panel. The loader script is injected lazily, once, and without data
 * attributes so it does not initialise itself.
 */
@Injectable({ providedIn: 'root' })
export class DiwaLoader {
  private readonly document = inject(DOCUMENT);
  private scriptLoad: Promise<void> | null = null;
  private active: string | null = null;
  /** The page-load start and card clicks run one at a time, in call order. */
  private queue: Promise<void> = Promise.resolve();

  /** Opens the widget for `agentId`, switching agents if needed. Rejects with a readable message. */
  open(agentId: string): Promise<void> {
    return this.enqueue(() => this.start(agentId, true));
  }

  /**
   * Shows the agent's launcher, closed, in the corner set in its appearance. Never rejects: if
   * something fails, the launcher just does not appear. An agent the visitor already opened
   * from a card is left as it is.
   */
  async showLauncher(agentId: string): Promise<void> {
    await this.enqueue(async () => {
      if (!this.active) await this.start(agentId, false);
    }).catch(() => undefined);
  }

  private enqueue(task: () => Promise<void>): Promise<void> {
    const run = this.queue.then(task);
    this.queue = run.catch(() => undefined);
    return run;
  }

  private async start(agentId: string, autoOpen: boolean): Promise<void> {
    try {
      await this.loadScript(environment.embedLoaderUrl);
    } catch {
      throw new Error('The assistant could not be loaded. Please try again later.');
    }
    const api = this.document.defaultView?.Diwa;
    if (!api) throw new Error('The assistant is unavailable right now.');

    try {
      if (this.active === agentId) {
        if (autoOpen) api.open();
        return;
      }
      // Only one widget exists per page: destroy before switching agents.
      await api.destroy();
      this.active = null;
      await api.init({ agentId, apiUrl: environment.apiUrl, deployment: 'portfolio', autoOpen });
      this.active = agentId;
    } catch {
      this.active = null;
      throw new Error('The assistant could not start. Please try again later.');
    }
  }

  private loadScript(src: string): Promise<void> {
    if (this.scriptLoad) return this.scriptLoad;
    this.scriptLoad = new Promise<void>((resolve, reject) => {
      const script = this.document.createElement('script');
      script.src = src;
      script.async = true;
      script.onload = () => resolve();
      script.onerror = () => {
        script.remove();
        this.scriptLoad = null; // allow a later retry
        reject(new Error(`Failed to load ${src}`));
      };
      this.document.head.appendChild(script);
    });
    return this.scriptLoad;
  }
}
