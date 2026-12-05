import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, input, signal, viewChild, type ElementRef } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DomSanitizer } from '@angular/platform-browser';
import { environment } from '../../../../environments/environment';
import { AuthService } from '../../../core/auth/auth.service';
import type { AgentDetail } from '../../../shared/models';

@Component({
  selector: 'app-voice-playground',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(window:message)': 'onMessage($event)' },
  template: `
    @if (frame(); as target) {
      <div class="bg-mist/60 p-3 sm:p-5">
        @if (issue(); as message) {
          <div class="mx-auto mb-3 flex max-w-lg flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-white p-3 text-sm" role="alert">
            <p>{{ message }}</p>
            <button type="button" class="btn btn-sm btn-quiet" (click)="reload()">Reload voice preview</button>
          </div>
        } @else if (!ready()) {
          <p class="mb-3 text-center text-sm text-ink-2" role="status">Connecting to the voice preview…</p>
        }

        @for (version of [frameVersion()]; track version) {
          <iframe
            #voiceFrame
            class="mx-auto block h-[38rem] w-full max-w-lg rounded-xl border border-line bg-white"
            title="DIWA voice playground"
            [src]="target.url"
            allow="microphone; autoplay"
            referrerpolicy="no-referrer"
            (load)="sendToken()"
          ></iframe>
        }
      </div>
    } @else {
      <p class="p-5 text-sm text-danger-ink" role="alert">The voice preview URL is missing or invalid.</p>
    }
  `,
})
export class VoicePlayground {
  private readonly auth = inject(AuthService);
  private readonly sanitizer = inject(DomSanitizer);
  private readonly destroyRef = inject(DestroyRef);
  private readonly iframe = viewChild<ElementRef<HTMLIFrameElement>>('voiceFrame');
  private connectTimer?: ReturnType<typeof setTimeout>;

  readonly agent = input.required<AgentDetail>();
  private readonly agentId = computed(() => this.agent().id);
  protected readonly frameVersion = signal(0);
  protected readonly ready = signal(false);
  protected readonly issue = signal<string | null>(null);

  protected readonly frame = computed(() => {
    try {
      const base = environment.orbAppUrl.replace(/\/+$/, '');
      const url = new URL(base + '/playground');
      if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
      url.searchParams.set('agentId', this.agentId());
      return { url: this.sanitizer.bypassSecurityTrustResourceUrl(url.href), origin: url.origin };
    } catch {
      return null;
    }
  });

  constructor() {
    this.auth.tokenRefreshed$.pipe(takeUntilDestroyed()).subscribe((token) => this.postToken(token));
    effect(() => {
      if (this.frame()) this.waitForReady();
    });
    this.destroyRef.onDestroy(() => clearTimeout(this.connectTimer));
  }

  protected onMessage(event: MessageEvent<unknown>): void {
    const message = event.data;
    if (event.origin !== this.frame()?.origin || event.source !== this.iframe()?.nativeElement.contentWindow) return;
    if (!message || typeof message !== 'object' || !('type' in message) || message.type !== 'DIWA_ORB_PLAYGROUND_READY') return;
    this.ready.set(true);
    this.issue.set(null);
    clearTimeout(this.connectTimer);
    void this.sendToken();
  }

  protected async sendToken(): Promise<void> {
    const target = this.iframe()?.nativeElement.contentWindow;
    if (!target) return;
    try {
      const token = await this.auth.accessToken();
      if (this.destroyRef.destroyed || target !== this.iframe()?.nativeElement.contentWindow) return;
      if (!token) {
        this.issue.set('Sign in again to start a voice session.');
        return;
      }
      this.postToken(this.auth.session()?.access_token ?? token);
    } catch {
      if (!this.destroyRef.destroyed) this.issue.set('Could not refresh the sign-in for the voice session.');
    }
  }

  protected reload(): void {
    this.frameVersion.update((version) => version + 1);
    this.waitForReady();
  }

  private postToken(token: string): void {
    const agent = this.agent();
    const target = this.frame();
    if (!target) return;
    const appearance = agent.config.appearance;
    this.iframe()?.nativeElement.contentWindow?.postMessage({
      type: 'DIWA_ORB_ADMIN_TOKEN',
      token,
      agentId: agent.id,
      appearance: { ...appearance, displayName: appearance.displayName || agent.name },
    }, target.origin);
  }

  private waitForReady(): void {
    clearTimeout(this.connectTimer);
    this.ready.set(false);
    this.issue.set(null);
    this.connectTimer = setTimeout(() => {
      if (!this.ready() && !this.issue()) {
        this.issue.set('The voice preview could not connect. Check that the voice app is running and allows this admin origin.');
      }
    }, 12000);
  }
}
