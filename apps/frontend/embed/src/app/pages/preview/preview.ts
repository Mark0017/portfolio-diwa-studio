import { ChangeDetectionStrategy, Component, DestroyRef, afterNextRender, computed, inject, signal } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { environment } from '../../../environments/environment';

interface DiwaLoader {
  init(options: { agentId: string; apiUrl: string; autoOpen?: boolean }): Promise<void>;
  open(): void;
  close(): void;
  destroy(): void;
}

interface LoaderErrorDetail {
  code?: string;
  message?: string;
}

type PreviewStatus = 'missing' | 'loading' | 'ready' | 'error';

const LOADER_PATH = '/embed-loader.js';

function loader(): DiwaLoader | undefined {
  return (window as unknown as { Diwa?: DiwaLoader }).Diwa;
}

/**
 * `/preview?agentId=…` — a stand-in host website that installs the real widget with the same
 * snippet customers use. The embed app's own origin may use an agent before domains are set.
 */
@Component({
  selector: 'app-preview',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './preview.html',
})
export class Preview {
  protected readonly agentId = inject(ActivatedRoute).snapshot.queryParamMap.get('agentId')?.trim() || null;
  protected readonly status = signal<PreviewStatus>(this.agentId ? 'loading' : 'missing');
  protected readonly error = signal<LoaderErrorDetail | null>(null);
  protected readonly agentName = signal<string | null>(null);
  protected readonly copied = signal(false);

  protected readonly snippet = computed(() =>
    [
      '<script',
      `  src="${window.location.origin}${LOADER_PATH}"`,
      `  data-agent-id="${this.agentId ?? 'AGENT_ID'}"`,
      `  data-api-url="${environment.apiUrl}"`,
      '  defer>',
      '</script>',
    ].join('\n'),
  );

  private script: HTMLScriptElement | null = null;

  constructor() {
    const destroyRef = inject(DestroyRef);

    const onReady = (event: Event) => {
      const detail = (event as CustomEvent<{ name?: string }>).detail;
      this.agentName.set(detail?.name ?? null);
      this.error.set(null);
      this.status.set('ready');
    };
    const onError = (event: Event) => {
      this.error.set((event as CustomEvent<LoaderErrorDetail>).detail ?? {});
      this.status.set('error');
    };
    window.addEventListener('diwa:ready', onReady);
    window.addEventListener('diwa:error', onError);

    afterNextRender(() => {
      if (this.agentId) this.install(this.agentId);
    });

    destroyRef.onDestroy(() => {
      window.removeEventListener('diwa:ready', onReady);
      window.removeEventListener('diwa:error', onError);
      loader()?.destroy();
      this.script?.remove();
    });
  }

  protected openChat(): void {
    loader()?.open();
  }

  protected restart(): void {
    const diwa = loader();
    if (!this.agentId || !diwa) return;
    diwa.destroy();
    this.error.set(null);
    this.status.set('loading');
    diwa.init({ agentId: this.agentId, apiUrl: environment.apiUrl }).catch(() => undefined);
  }

  protected async copySnippet(): Promise<void> {
    try {
      await navigator.clipboard.writeText(this.snippet());
      this.copied.set(true);
      setTimeout(() => this.copied.set(false), 1800);
    } catch {
      // Clipboard unavailable; the snippet stays selectable.
    }
  }

  /** Adds the loader exactly as the install snippet does (auto-init from data attributes). */
  private install(agentId: string): void {
    if (loader()) {
      this.restart();
      return;
    }
    const script = document.createElement('script');
    script.src = LOADER_PATH;
    script.defer = true;
    script.dataset['agentId'] = agentId;
    script.dataset['apiUrl'] = environment.apiUrl;
    script.addEventListener('error', () => {
      this.error.set({ code: 'LOADER_MISSING', message: `Could not load ${LOADER_PATH}.` });
      this.status.set('error');
    });
    document.body.appendChild(script);
    this.script = script;
  }
}
