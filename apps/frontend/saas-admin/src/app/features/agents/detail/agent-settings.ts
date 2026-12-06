import { ChangeDetectionStrategy, Component, computed, DestroyRef, effect, inject, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink, ActivatedRoute } from '@angular/router';
import { firstValueFrom, type Observable } from 'rxjs';
import { apiErrorMessage } from '../../../core/http/api-error';
import { ModelCatalogStore } from '../../../core/state/model-catalog.store';
import { ToastService } from '../../../core/ui/toast.service';
import { AgentsApi } from '../../../shared/api/agents-api';
import type { AgentDetail } from '../../../shared/models';
import { AgentAvatar } from '../../../shared/ui/agent-avatar';
import { CodeBlock } from '../../../shared/ui/code-block';
import { ErrorState } from '../../../shared/ui/error-state';
import { SaveBar } from '../../../shared/ui/save-bar';
import { Skeleton } from '../../../shared/ui/skeleton';
import { StatusPill } from '../../../shared/ui/status-pill';
import { formSignals } from '../../../shared/utils/form-state';
import { TARGET_ICONS, TARGET_LABELS, TARGET_STATUS } from '../../../shared/utils/labels';
import {
  appearanceFromSettings,
  basicsFromAgent,
  createAppearanceForm,
  createBasicsForm,
  createDeploymentForm,
  createInstructionsForm,
  createModelForm,
  createPersonalityForm,
  createVoiceForm,
  deploymentFromAgent,
  instructionsFromConfig,
  modelFromConfig,
  personalityFromConfig,
  toAppearancePayload,
  toDeploymentPayload,
  toInstructionsPayload,
  toModelPayload,
  toPersonalityPayload,
  toUpdateAgent,
  toVoicePayload,
  voiceFromSettings,
} from '../shared/agent-forms';
import { AppearanceFields } from '../shared/appearance-fields';
import { BasicsFields } from '../shared/basics-fields';
import { DeploymentFields } from '../shared/deployment-fields';
import { InstructionsFields } from '../shared/instructions-fields';
import { ModelFields } from '../shared/model-fields';
import { PersonalityFields } from '../shared/personality-fields';
import { VoiceFields } from '../shared/voice-fields';
import type { SettingsTab } from './agent-detail.routes';
import { AgentDetailState } from './agent-detail.state';

const AVATAR_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];

@Component({
  selector: 'app-agent-settings',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink, AgentAvatar, AppearanceFields, BasicsFields, CodeBlock, DeploymentFields, ErrorState,
    InstructionsFields, ModelFields, PersonalityFields, SaveBar, Skeleton, StatusPill, VoiceFields,
  ],
  host: { '(window:beforeunload)': 'beforeUnload($event)' },
  templateUrl: './agent-settings.html',
})
export class AgentSettings {
  private readonly api = inject(AgentsApi);
  private readonly toast = inject(ToastService);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly detail = inject(AgentDetailState);
  protected readonly catalogStore = inject(ModelCatalogStore);
  protected readonly tab = inject(ActivatedRoute).snapshot.data['tab'] as SettingsTab;
  /** Tabs that render model or voice options from the server's catalog. */
  protected readonly needsCatalog = this.tab === 'model' || this.tab === 'voice' || this.tab === 'personality';

  protected readonly forms = {
    basics: createBasicsForm(),
    personality: createPersonalityForm(),
    instructions: createInstructionsForm(),
    model: createModelForm(),
    voice: createVoiceForm(),
    appearance: createAppearanceForm(),
    deployment: createDeploymentForm(),
  };
  private readonly form = this.forms[this.tab];
  private readonly formState = formSignals<unknown>(this.form);
  protected readonly basics = formSignals(this.forms.basics).value;
  protected readonly saving = signal(false);
  protected readonly uploadingAvatar = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly avatarError = signal<string | null>(null);
  protected readonly categories = signal<string[]>([]);
  protected readonly dirty = this.formState.dirty;
  protected readonly valid = this.formState.valid;

  protected readonly targets = computed(() => {
    const agent = this.detail.agent();
    if (!agent) return [];
    return (['portfolio', 'embed', 'orb'] as const).map((target) => ({
      target,
      name: TARGET_LABELS[target],
      icon: TARGET_ICONS[target],
      status: TARGET_STATUS[agent.targets[target]],
      snippet: target === 'embed' ? agent.install.embedSnippet : target === 'orb' ? agent.install.orbSnippet : null,
      preview: target === 'embed' ? agent.install.embedPreviewUrl : target === 'orb' ? agent.install.orbPreviewUrl : null,
    }));
  });

  constructor() {
    if (this.needsCatalog) this.catalogStore.ensure();
    if (this.tab === 'basics') {
      this.api.categories().pipe(takeUntilDestroyed()).subscribe({
        next: (categories) => this.categories.set(categories),
        error: () => undefined,
      });
    }

    let loadedId: string | undefined;
    effect(() => {
      const agent = this.detail.agent();
      if (!agent || agent.id === loadedId) return;
      loadedId = agent.id;
      untracked(() => this.reset(agent));
    });
  }

  hasUnsavedChanges(): boolean {
    return !this.detail.deleted() && this.dirty();
  }

  protected beforeUnload(event: BeforeUnloadEvent): void {
    if (!this.hasUnsavedChanges()) return;
    event.preventDefault();
    event.returnValue = '';
  }

  protected discard(): void {
    const agent = this.detail.agent();
    if (agent) this.reset(agent);
  }

  protected async save(): Promise<void> {
    const agent = this.detail.agent();
    if (!agent || this.detail.busy() || !this.dirty()) return;
    this.form.markAllAsTouched();
    if (this.form.invalid) return;
    this.detail.busy.set(true);
    this.saving.set(true);
    this.error.set(null);
    try {
      const updated = await firstValueFrom(this.update(agent));
      this.detail.update(updated);
      if (this.detail.agent()?.id === agent.id && !this.destroyRef.destroyed) this.reset(updated);
      this.toast.success('Agent settings saved');
    } catch (err) {
      this.error.set(apiErrorMessage(err, 'Could not save the agent settings.'));
    } finally {
      this.saving.set(false);
      this.detail.busy.set(false);
    }
  }

  protected async uploadAvatar(input: HTMLInputElement): Promise<void> {
    const file = input.files?.[0];
    input.value = '';
    const agent = this.detail.agent();
    if (!file || !agent || this.detail.busy()) return;
    this.avatarError.set(null);
    if (!AVATAR_TYPES.includes(file.type) || file.size > 2 * 1024 * 1024) {
      this.avatarError.set('Choose a PNG, JPEG, WebP or GIF image up to 2 MB.');
      return;
    }

    this.detail.busy.set(true);
    this.uploadingAvatar.set(true);
    try {
      const { avatarUrl } = await firstValueFrom(this.api.uploadAvatar(agent.id, file));
      this.detail.setAvatar(agent.id, avatarUrl);
      if (this.detail.agent()?.id === agent.id && !this.destroyRef.destroyed) {
        this.forms.basics.controls.avatarUrl.reset(avatarUrl);
        if (Object.values(this.forms.basics.controls).every((field) => field.pristine)) this.form.markAsPristine();
      }
      this.toast.success('Avatar uploaded');
    } catch (err) {
      this.avatarError.set(apiErrorMessage(err, 'Could not upload the avatar.'));
    } finally {
      this.uploadingAvatar.set(false);
      this.detail.busy.set(false);
    }
  }

  private reset(agent: AgentDetail): void {
    this.error.set(null);
    this.avatarError.set(null);
    const { config, deployment } = agent;
    switch (this.tab) {
      case 'basics': this.forms.basics.reset(basicsFromAgent(agent)); break;
      case 'personality': this.forms.personality.reset(personalityFromConfig(config)); break;
      case 'instructions': this.forms.instructions.reset(instructionsFromConfig(config)); break;
      case 'model': this.forms.model.reset(modelFromConfig(config)); break;
      case 'voice': this.forms.voice.reset(voiceFromSettings(config.voice)); break;
      case 'appearance': this.forms.appearance.reset(appearanceFromSettings(config.appearance)); break;
      case 'deployment': this.forms.deployment.reset(deploymentFromAgent(deployment)); break;
    }
  }

  private update(agent: AgentDetail): Observable<AgentDetail> {
    const { id } = agent;
    switch (this.tab) {
      case 'basics':
        return this.api.update(id, toUpdateAgent(this.forms.basics.getRawValue()));
      case 'personality':
        return this.api.updateConfig(id, toPersonalityPayload(this.forms.personality.getRawValue()));
      case 'instructions':
        return this.api.updateConfig(id, toInstructionsPayload(this.forms.instructions.getRawValue()));
      case 'model':
        return this.api.updateConfig(id, toModelPayload(this.forms.model.getRawValue(), this.catalogStore.catalog()));
      case 'voice':
        return this.api.updateConfig(id, { voice: toVoicePayload(this.forms.voice.getRawValue()) });
      case 'appearance':
        return this.api.updateConfig(id, { appearance: toAppearancePayload(this.forms.appearance.getRawValue()) });
      case 'deployment': {
        const body = toDeploymentPayload(this.forms.deployment.getRawValue());
        if (body.portfolioFeatured === agent.deployment.portfolioFeatured) delete body.portfolioFeatured;
        return this.api.updateDeployment(id, body);
      }
    }
  }
}
