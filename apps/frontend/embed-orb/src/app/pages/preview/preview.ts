import { ChangeDetectionStrategy, Component, DestroyRef, afterNextRender, computed, inject, signal } from '@angular/core';
import { environment } from '../../../environments/environment';

interface DiwaOrbApi {
  init(options: { agentId: string; apiUrl: string }): Promise<void>;
  destroy(): void;
}

interface LoaderErrorDetail {
  code?: string | null;
  status?: number;
  message?: string;
}

interface LoaderReadyDetail {
  agent?: { displayName?: string; appearance?: { position?: string } };
}

type Status = 'missing' | 'loading' | 'live' | 'error';

/**
 * `/preview?agentId=<id>`: a stand-in host website that installs the real orb-loader.js
 * exactly like a customer site would, so the owner can try the assistant end to end.
 */
@Component({
  selector: 'app-preview',
  templateUrl: './preview.html',
  styleUrl: './preview.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Preview {
  protected readonly agentId = new URLSearchParams(window.location.search).get('agentId')?.trim() || null;
  protected readonly status = signal<Status>(this.agentId ? 'loading' : 'missing');
  protected readonly error = signal<LoaderErrorDetail | null>(null);
  protected readonly agentName = signal<string | null>(null);
  protected readonly corner = signal('bottom-right');
  protected readonly copied = signal(false);
  protected readonly apiUrl = environment.apiUrl;

  private readonly loaderUrl = new URL('orb-loader.js', document.baseURI).href;
  protected readonly snippet = computed(() =>
    [
      '<script',
      `  src="${this.loaderUrl}"`,
      `  data-agent-id="${this.agentId ?? 'AGENT_ID'}"`,
      `  data-api-url="${this.apiUrl}"`,
      '  defer>',
      '</script>',
    ].join('\n'),
  );
  protected readonly errorHint = computed(() => {
    const error = this.error();
    if (!error) return '';
    if (!error.status) return `The API at ${this.apiUrl} could not be reached. Check that the backend is running.`;
    switch (error.code) {
      case 'AGENT_UNAVAILABLE':
        return 'In the admin, check that the agent is active and public, the voice orb is enabled and voice is turned on.';
      case 'DOMAIN_NOT_ALLOWED':
        return 'Add this preview’s domain to the agent’s allowed domains, or allow all domains.';
      default:
        return 'Check the agent’s deployment settings in the admin, then reload this page.';
    }
  });

  constructor() {
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      if (!this.agentId) return;
      const agentId = this.agentId;
      const onReady = (event: Event) => {
        const detail = (event as CustomEvent<LoaderReadyDetail>).detail;
        this.agentName.set(detail?.agent?.displayName ?? null);
        this.corner.set(detail?.agent?.appearance?.position === 'bottom-left' ? 'bottom-left' : 'bottom-right');
        this.status.set('live');
      };
      const onError = (event: Event) => {
        this.error.set((event as CustomEvent<LoaderErrorDetail>).detail ?? { message: 'Unknown error.' });
        this.status.set('error');
      };
      window.addEventListener('diwaorb:ready', onReady);
      window.addEventListener('diwaorb:error', onError);

      const existing = (window as Window & { DiwaOrb?: DiwaOrbApi }).DiwaOrb;
      let script: HTMLScriptElement | null = null;
      if (existing) {
        existing.destroy();
        existing.init({ agentId, apiUrl: this.apiUrl }).catch(() => undefined);
      } else {
        script = document.createElement('script');
        script.src = this.loaderUrl;
        script.dataset['agentId'] = agentId;
        script.dataset['apiUrl'] = this.apiUrl;
        script.onerror = () => {
          this.error.set({ status: 0, message: 'orb-loader.js could not be loaded.' });
          this.status.set('error');
        };
        document.body.appendChild(script);
      }

      destroyRef.onDestroy(() => {
        window.removeEventListener('diwaorb:ready', onReady);
        window.removeEventListener('diwaorb:error', onError);
        (window as Window & { DiwaOrb?: DiwaOrbApi }).DiwaOrb?.destroy();
        script?.remove();
      });
    });
  }

  protected async copySnippet(): Promise<void> {
    try {
      await navigator.clipboard.writeText(this.snippet());
      this.copied.set(true);
      setTimeout(() => this.copied.set(false), 2000);
    } catch {
      /* clipboard blocked: the snippet stays selectable */
    }
  }
}
