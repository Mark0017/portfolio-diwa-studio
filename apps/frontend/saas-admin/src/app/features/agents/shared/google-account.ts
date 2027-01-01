import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import type { GoogleStatus } from '../../../shared/models';
import { StatusPill } from '../../../shared/ui/status-pill';
import type { GoogleProblem } from './integration-fields';

/** The Google account every agent shares, with what the owner can do about it. */
@Component({
  selector: 'app-google-account',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [StatusPill],
  template: `
    @if (status().account; as account) {
      <div class="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-line px-4 py-3">
        <i class="bi bi-google text-signal-ink" aria-hidden="true"></i>
        <p class="min-w-0 flex-1 basis-56 text-sm">
          <span class="break-all font-semibold text-ink">{{ account.email }}</span>
          <span class="block text-ink-3">Google account for all your agents</span>
        </p>
        <app-status-pill [tone]="account.needsReconnect ? 'danger' : 'live'" [label]="account.needsReconnect ? 'Reconnect Google' : 'Connected'" />
        <div class="flex gap-2">
          @if (canConnect()) {
            <button type="button" class="btn btn-xs btn-quiet" [disabled]="busy()" (click)="connect.emit()">Reconnect</button>
          }
          <button type="button" class="btn btn-xs btn-quiet text-danger-ink" [disabled]="busy()" (click)="disconnect.emit()">Disconnect</button>
        </div>
      </div>
    }
  `,
})
export class GoogleAccount {
  readonly status = input.required<GoogleStatus>();
  /** False while an agent is being created: there is no tab to return to yet. */
  readonly canConnect = input(true);
  readonly busy = input(false);
  readonly connect = output<void>();
  readonly disconnect = output<void>();
}

/** Shown in place of an integration's settings until Google allows what it needs. */
@Component({
  selector: 'app-google-connect',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="rounded-xl border border-line bg-mist/60 p-4" aria-labelledby="google-connect-title">
      <h4 id="google-connect-title" class="font-semibold text-ink">{{ title() }}</h4>
      @switch (problem()) {
        @case ('setup') {
          <p class="mt-1 max-w-[70ch] text-sm text-ink-2">
            Set {{ status()?.missing?.join(' and ') }} on the server and restart it. The README explains each step under "Connecting Google".
          </p>
        }
        @case ('unknown') {
          <p class="mt-1 text-sm text-ink-2">The server did not say whether Google is connected.</p>
          <button type="button" class="btn btn-sm btn-quiet mt-3" [disabled]="busy()" (click)="retry.emit()">Check again</button>
        }
        @default {
          @if (canConnect()) {
            <p class="mt-1 max-w-[70ch] text-sm text-ink-2">{{ reason() }}</p>
            <p class="mt-1 max-w-[70ch] text-sm text-ink-3">
              Choose the Google account that created the OAuth client in Google Cloud. For any other account, Google shows an error on its own page:
              if you see one, come back here and try again.
            </p>
            <button type="button" class="btn btn-sm btn-primary mt-3" [disabled]="busy()" (click)="connect.emit()">
              @if (busy()) { <span class="loading loading-spinner loading-xs" aria-hidden="true"></span> } @else { <i class="bi bi-google" aria-hidden="true"></i> }
              {{ problem() === 'connect' ? 'Connect Google' : problem() === 'reconnect' ? 'Reconnect Google' : 'Allow access' }}
            </button>
          } @else {
            <p class="mt-1 max-w-[70ch] text-sm text-ink-2">
              Create the agent first, then connect Google on its Integrations tab. Leaving for Google now would lose what you entered.
            </p>
          }
        }
      }
    </section>
  `,
})
export class GoogleConnect {
  readonly status = input<GoogleStatus | null>(null);
  readonly problem = input.required<GoogleProblem>();
  /** The app's name, such as "Gmail". */
  readonly app = input.required<string>();
  readonly canConnect = input(true);
  readonly busy = input(false);
  readonly connect = output<void>();
  readonly retry = output<void>();

  protected readonly title = computed(
    () =>
      ({
        setup: 'Google needs to be set up first',
        unknown: 'Google could not be checked',
        connect: 'Connect your Google account',
        reconnect: 'Reconnect your Google account',
        access: `Allow access to ${this.app()}`,
      })[this.problem()],
  );
  protected readonly reason = computed(
    () =>
      ({
        reconnect: 'Google no longer accepts the saved sign-in. This happens when access was removed or your Google password changed.',
        access: `You are connected, but ${this.app()} needs a permission you have not given yet.`,
      })[this.problem() as string] ?? `Sign in with Google and allow what ${this.app()} needs. You only do this once for all your agents.`,
  );
}
