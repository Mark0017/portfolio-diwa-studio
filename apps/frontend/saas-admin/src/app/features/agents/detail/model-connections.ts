import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { apiErrorMessage } from '../../../core/http/api-error';
import { ModelCatalogStore } from '../../../core/state/model-catalog.store';
import { ConfirmService } from '../../../core/ui/confirm.service';
import { ToastService } from '../../../core/ui/toast.service';
import { AgentsApi } from '../../../shared/api/agents-api';
import type { AgentModelKey } from '../../../shared/models';
import { formSignals } from '../../../shared/utils/form-state';
import { AgentDetailState } from './agent-detail.state';

type Channel = AgentModelKey['channel'];
type Provider = AgentModelKey['provider'];

@Component({
  selector: 'app-model-connections',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule],
  templateUrl: './model-connections.html',
})
export class ModelConnections {
  private readonly api = inject(AgentsApi);
  private readonly toast = inject(ToastService);
  private readonly confirm = inject(ConfirmService);
  protected readonly detail = inject(AgentDetailState);
  protected readonly catalog = inject(ModelCatalogStore).catalog;
  protected readonly editing = signal<Channel | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly form = new FormGroup({
    provider: new FormControl<Provider>('openai', { nonNullable: true }),
    model: new FormControl('', { nonNullable: true }),
    apiKey: new FormControl('', { nonNullable: true }),
  });
  private readonly state = formSignals(this.form);
  readonly unsaved = computed(() => !!this.editing() && this.state.dirty());
  protected readonly providers = computed(() => this.catalog()?.chatProviders ?? []);
  protected readonly models = computed(() => this.providers().find((p) => p.id === this.state.value().provider)?.models ?? []);
  protected readonly channels = computed(() => {
    const agent = this.detail.agent();
    if (!agent) return [];
    const text = agent.modelKeys?.find((key) => key.channel === 'TEXT');
    const voice = agent.modelKeys?.find((key) => key.channel === 'VOICE');
    const live = this.catalog()?.live.find((model) => model.id === agent.config.voice.liveModel);
    return [
      { id: 'TEXT', title: 'Chat', icon: 'bi-chat-left-text', key: text, model: text?.model ?? agent.modelInfo?.label ?? agent.config.model,
        description: 'Use DIWA’s Gemini account or connect OpenAI or Claude for this agent’s replies.' },
      { id: 'VOICE', title: 'Voice calls', icon: 'bi-mic', key: voice, model: live?.label ?? agent.config.voice.liveModel,
        description: 'Live calls use Gemini. Connect a Google Gemini key to bill your own account.' },
    ] as const;
  });

  protected edit(channel: Channel | null, key?: AgentModelKey): void {
    const first = this.providers()[0];
    this.form.reset({
      provider: key?.provider ?? (channel === 'VOICE' ? 'google' : first?.id ?? 'openai'),
      model: key?.model ?? first?.models[0] ?? '', apiKey: '',
    });
    this.editing.set(channel);
    this.error.set(null);
  }

  protected changeProvider(): void {
    this.form.controls.apiKey.reset('');
    this.form.controls.model.setValue(this.models()[0] ?? '');
    this.error.set(null);
  }

  protected reuse(key?: AgentModelKey): boolean {
    return key?.channel === 'TEXT' && key.provider === this.state.value().provider;
  }

  protected async save(channel: Channel, key?: AgentModelKey): Promise<void> {
    const { provider, model, apiKey } = this.form.getRawValue();
    const secret = apiKey.trim();
    if ((!this.reuse(key) || secret) && !/^[!-~]{16,1000}$/.test(secret)) {
      this.error.set('Enter a valid API key without spaces.');
      return;
    }
    await this.update({ channel, provider, model: channel === 'TEXT' ? model : null, apiKey: secret || undefined });
  }

  protected async reset(channel: Channel): Promise<void> {
    if (await this.confirm.confirm({
      title: 'Return to the default AI?',
      message: 'This deletes the saved key for this channel. Future requests will use the DIWA account.',
      confirmLabel: 'Remove key',
    })) await this.update({ channel, provider: 'default' });
  }

  private async update(body: Parameters<AgentsApi['setModelKey']>[1]): Promise<void> {
    const agent = this.detail.agent();
    if (!agent || this.detail.busy()) return;
    this.detail.busy.set(true);
    this.error.set(null);
    try {
      this.detail.update(await firstValueFrom(this.api.setModelKey(agent.id, body)));
      this.edit(null);
      this.toast.success(body.provider === 'default' ? 'Default AI restored' : 'Provider saved', 'Test the saved settings in Try it.');
    } catch (error) {
      this.error.set(apiErrorMessage(error, 'Could not save the provider.'));
    } finally {
      this.detail.busy.set(false);
    }
  }
}
