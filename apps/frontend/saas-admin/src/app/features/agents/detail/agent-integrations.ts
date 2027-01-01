import { afterNextRender, ChangeDetectionStrategy, Component, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { apiErrorMessage } from '../../../core/http/api-error';
import { ToastService } from '../../../core/ui/toast.service';
import { IntegrationsApi } from '../../../shared/api/integrations-api';
import type { Integration } from '../../../shared/models';
import { ErrorState } from '../../../shared/ui/error-state';
import { Skeleton } from '../../../shared/ui/skeleton';
import { IntegrationEditor, type GoogleReturn, type IntegrationStore } from '../shared/integration-editor';
import { AgentDetailState } from './agent-detail.state';

@Component({
  selector: 'app-agent-integrations',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IntegrationEditor, ErrorState, Skeleton],
  host: { '(window:beforeunload)': 'beforeUnload($event)' },
  template: `
    <section class="panel" aria-labelledby="integrations-title">
      <div class="panel-head">
        <div>
          <h2 id="integrations-title" class="panel-title">Integrations</h2>
          <p class="mt-1 text-sm text-ink-3">What the agent can do in your other apps while it talks with visitors.</p>
        </div>
      </div>
      <div class="panel-body">
        @if (error(); as message) {
          <app-error-state title="Could not load the integrations" [message]="message" (retry)="load()" />
        } @else if (items(); as list) {
          <app-integration-editor [items]="list" [store]="store" [agentId]="agentId()" [googleReturn]="googleReturn" />
        } @else {
          <app-skeleton [rows]="3" />
        }
      </div>
    </section>
  `,
})
export class AgentIntegrations {
  private readonly api = inject(IntegrationsApi);
  private readonly toast = inject(ToastService);
  private readonly detail = inject(AgentDetailState);
  protected readonly agentId = computed(() => this.detail.agent()?.id ?? '');
  private readonly editor = viewChild(IntegrationEditor);

  /** Set when Google has just sent the owner back here. */
  protected readonly googleReturn = this.takeGoogleReturn();
  protected readonly items = signal<Integration[] | null>(null);
  protected readonly error = signal<string | null>(null);

  protected readonly store: IntegrationStore = {
    save: async ({ name, whenToUse, settings, ...draft }, original) => {
      const id = this.agentId();
      if (original) this.replace(await firstValueFrom(this.api.update(id, original.id, { name, whenToUse, settings })));
      else {
        const added = await firstValueFrom(this.api.create(id, { ...draft, name, whenToUse, settings }));
        this.items.update((items) => [...(items ?? []), added]);
      }
      this.toast.success(original ? 'Integration saved' : 'Integration added');
    },
    test: ({ provider, settings }, original) =>
      firstValueFrom(original ? this.api.testSaved(this.agentId(), original.id, settings) : this.api.test(provider, settings)),
    setEnabled: async (item, enabled) => this.replace(await firstValueFrom(this.api.update(this.agentId(), item.id, { enabled }))),
    remove: async (item) => {
      await firstValueFrom(this.api.remove(this.agentId(), item.id));
      this.items.update((items) => (items ?? []).filter(({ id }) => id !== item.id));
      this.toast.success('Integration removed');
    },
  };

  constructor() {
    effect(() => {
      if (this.agentId()) untracked(() => void this.load());
    });
  }

  hasUnsavedChanges(): boolean {
    return !this.detail.deleted() && !!this.editor()?.unsaved();
  }

  protected beforeUnload(event: BeforeUnloadEvent): void {
    if (this.hasUnsavedChanges()) event.preventDefault();
  }

  protected async load(): Promise<void> {
    const id = this.agentId();
    this.error.set(null);
    this.items.set(null);
    try {
      const items = await firstValueFrom(this.api.list(id));
      if (this.agentId() === id) this.items.set(items);
    } catch (error) {
      if (this.agentId() === id) this.error.set(apiErrorMessage(error));
    }
  }

  /** Reads how the sign-in went and clears it from the address, so that reloading does not repeat it. */
  private takeGoogleReturn(): GoogleReturn | null {
    const route = inject(ActivatedRoute);
    const router = inject(Router);
    const { queryParamMap: params } = route.snapshot;
    const result = params.get('google');
    if (!result) return null;
    afterNextRender(() => {
      void router.navigate([], { relativeTo: route, queryParams: { google: null, access: null }, queryParamsHandling: 'merge', replaceUrl: true });
    });
    return { result, access: params.get('access') };
  }

  private replace(item: Integration): void {
    this.items.update((items) => (items ?? []).map((other) => (other.id === item.id ? item : other)));
  }
}
