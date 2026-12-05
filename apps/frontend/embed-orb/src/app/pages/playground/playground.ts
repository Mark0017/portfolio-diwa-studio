import { ChangeDetectionStrategy, Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { environment } from '../../../environments/environment';
import { ParentBridge } from '../../services/parent-bridge';
import { VoiceClient } from '../../services/voice-client';
import { VoicePanel } from '../../shared/components/voice-panel/voice-panel';
import type { AppearanceSettings } from '../../shared/models/interface/agent.interface';
import type { AdminTokenMessage, PlaygroundToAdminMessage } from '../../shared/models/interface/bridge.interface';
import { resolveAppearance } from '../../shared/utils/appearance';

/**
 * Owner voice playground (docs/api-contract.md §6), embedded by saas-admin as
 * `/playground?agentId=<id>`. No launcher and no visitor session: the admin hands over its
 * Supabase access token and the socket starts with `{ type: 'start', adminToken, agentId }`.
 */
@Component({
  selector: 'app-playground',
  imports: [VoicePanel],
  providers: [VoiceClient, ParentBridge],
  template: `
    <main class="playground">
      <app-voice-panel
        class="playground-panel"
        subtitle="Test conversation"
        [appearance]="appearance()"
        [blockedTitle]="blocked()?.title ?? null"
        [blockedDetail]="blocked()?.detail ?? null"
        (startRequested)="start()"
      />
    </main>
  `,
  styles: `
    :host {
      display: block;
      height: 100%;
    }
    .playground {
      display: flex;
      justify-content: center;
      height: 100%;
      padding: 12px;
    }
    .playground-panel {
      width: 100%;
      max-width: 460px;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Playground {
  private readonly client = inject(VoiceClient);
  private readonly bridge = inject(ParentBridge);
  private readonly queryAgentId = new URLSearchParams(window.location.search).get('agentId')?.trim() || null;

  private readonly adminToken = signal<string | null>(null);
  private readonly agentId = signal<string | null>(this.queryAgentId);
  private readonly adminAppearance = signal<Partial<AppearanceSettings> | null>(null);
  /** Origin of the admin window that sent the latest token; events go back there only. */
  private adminOrigin: string | null = null;

  protected readonly appearance = computed(() =>
    resolveAppearance(this.adminAppearance(), { displayName: 'Your agent', prefersDark: false, defaultTheme: 'dark' }),
  );

  protected readonly blocked = computed<{ title: string; detail: string } | null>(() => {
    if (!this.bridge.framed) {
      return { title: 'Open this from the admin panel', detail: 'The playground runs inside the agent’s voice tab in DIWA admin.' };
    }
    if (!this.agentId()) return { title: 'No agent selected', detail: 'The playground needs an agent id from the admin panel.' };
    if (!this.adminToken()) {
      return { title: 'Waiting for the admin panel…', detail: 'Start becomes available once the admin panel shares your sign-in.' };
    }
    return null;
  });

  constructor() {
    this.bridge.listen(environment.adminOrigins, (data, origin) => {
      if (data.type !== 'DIWA_ORB_ADMIN_TOKEN') return;
      const message = data as unknown as AdminTokenMessage;
      if (typeof message.token !== 'string' || !message.token) return;
      this.adminOrigin = origin;
      this.adminToken.set(message.token);
      if (typeof message.agentId === 'string' && message.agentId) this.agentId.set(message.agentId);
      if (message.appearance && typeof message.appearance === 'object') this.adminAppearance.set(message.appearance);
    });

    this.client.hooks = {
      transcript: (role, text, entryId) => this.notify({ type: 'DIWA_ORB_TRANSCRIPT', role, text, entryId }),
    };

    effect(() => {
      const state = this.client.state();
      untracked(() => this.notify({ type: 'DIWA_ORB_STATE', state }));
    });

    // Non-matching target origins are silently dropped by the browser.
    for (const origin of environment.adminOrigins) this.bridge.post({ type: 'DIWA_ORB_PLAYGROUND_READY' }, origin);
  }

  protected start(): void {
    const agentId = this.agentId();
    if (!agentId || !this.adminToken()) return;
    // Read the token at start time: the admin keeps refreshing it.
    this.client.start({ auth: () => ({ adminToken: this.adminToken() ?? '', agentId }) });
  }

  private notify(message: PlaygroundToAdminMessage): void {
    const targets = this.adminOrigin ? [this.adminOrigin] : environment.adminOrigins;
    for (const origin of targets) this.bridge.post(message, origin);
  }
}
