import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, effect, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import type { AbstractControl } from '@angular/forms';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import type { HasUnsavedChanges } from '../../../core/auth/guards';
import { apiErrorMessage } from '../../../core/http/api-error';
import { ModelCatalogStore } from '../../../core/state/model-catalog.store';
import { ToastService } from '../../../core/ui/toast.service';
import { AgentsApi } from '../../../shared/api/agents-api';
import type { AgentDetail, CreateAgent } from '../../../shared/models';
import { ErrorState } from '../../../shared/ui/error-state';
import { PageHeader } from '../../../shared/ui/page-header';
import { slugify } from '../../../shared/utils/format';
import {
  createAppearanceForm,
  createBasicsForm,
  createDeploymentForm,
  createInstructionsForm,
  createModelForm,
  createPersonalityForm,
  createVoiceForm,
  defaultModelValue,
  toAppearancePayload,
  toDeploymentPayload,
  toInstructionsPayload,
  toModelPayload,
  toPersonalityPayload,
  toUpdateAgent,
  toVoicePayload,
} from '../shared/agent-forms';
import { AppearanceFields } from '../shared/appearance-fields';
import { BasicsFields } from '../shared/basics-fields';
import { DeploymentFields } from '../shared/deployment-fields';
import { InstructionsFields } from '../shared/instructions-fields';
import { ModelFields } from '../shared/model-fields';
import { PersonalityFields } from '../shared/personality-fields';
import { VoiceFields } from '../shared/voice-fields';

const TEMPLATES = [
  {
    label: 'Customer support',
    category: 'Support',
    instructions: 'Help customers resolve product and service issues using the approved knowledge base. Ask for relevant details, guide customers through one step at a time, and direct unresolved issues to the support team.',
  },
  {
    label: 'Portfolio guide',
    category: 'Portfolio',
    instructions: 'Guide visitors through the projects, skills and services described in the portfolio. Use the supplied portfolio facts, highlight relevant projects, and point interested visitors to the contact form.',
  },
  {
    label: 'FAQ assistant',
    category: 'FAQ',
    instructions: 'Answer common questions using the provided FAQ and knowledge sources. Keep answers direct, include a relevant reference when available, and say when the supplied information does not cover a question.',
  },
  {
    label: 'Sales assistant',
    category: 'Sales',
    instructions: 'Help visitors find an offering that suits their needs. Ask what they are trying to achieve, explain only documented features and pricing, and direct interested visitors to the approved contact channel.',
  },
  {
    label: 'Voice receptionist',
    category: 'Reception',
    instructions: 'Greet callers, ask how you can help, and give short spoken answers. Share verified hours and contact information from your knowledge sources. Direct requests that you cannot handle to the appropriate team.',
  },
] as const;

const STEPS = ['Basics', 'Personality', 'Instructions', 'Model', 'Voice', 'Appearance', 'Deployment', 'Review'] as const;
const REVIEW = STEPS.length - 1;

@Component({
  selector: 'app-agent-create',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    NgTemplateOutlet, PageHeader, ErrorState, BasicsFields, PersonalityFields, InstructionsFields,
    ModelFields, VoiceFields, AppearanceFields, DeploymentFields,
  ],
  templateUrl: './agent-create.html',
  host: { '(window:beforeunload)': 'beforeUnload($event)' },
})
export class AgentCreate implements HasUnsavedChanges {
  private readonly api = inject(AgentsApi);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly models = inject(ModelCatalogStore);

  protected readonly steps = STEPS;
  protected readonly templates = TEMPLATES;
  protected readonly review = REVIEW;
  protected readonly step = signal(0);
  protected readonly furthest = signal(0);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly validationError = signal(false);
  protected readonly createdId = signal<string | null>(null);
  protected readonly categories = signal<string[]>([]);

  protected readonly basics = createBasicsForm();
  protected readonly personality = createPersonalityForm();
  protected readonly instructions = createInstructionsForm();
  protected readonly model = createModelForm();
  protected readonly voice = createVoiceForm();
  protected readonly appearance = createAppearanceForm();
  protected readonly deployment = createDeploymentForm();

  private readonly forms: readonly AbstractControl[] = [
    this.basics, this.personality, this.instructions, this.model, this.voice, this.appearance, this.deployment,
  ];
  constructor() {
    this.models.ensure();
    this.api.categories().pipe(takeUntilDestroyed()).subscribe({
      next: (categories) => this.categories.set(categories),
      error: () => undefined,
    });
    const { name, slug } = this.basics.controls;
    name.valueChanges.pipe(takeUntilDestroyed()).subscribe((value) => {
      if (!slug.dirty) slug.setValue(slugify(value).replace(/-$/, ''));
    });
    effect(() => {
      const catalog = this.models.catalog();
      if (!catalog) return;
      if (!this.model.controls.model.value) this.model.patchValue(defaultModelValue(catalog));
      if (!this.voice.controls.liveModel.value) this.voice.controls.liveModel.setValue(catalog.defaultLiveModel);
    });
  }

  hasUnsavedChanges(): boolean {
    return !this.createdId() && this.forms.some((form) => form.dirty);
  }

  protected beforeUnload(event: BeforeUnloadEvent): void {
    if (this.hasUnsavedChanges()) event.preventDefault();
  }

  protected applyTemplate(event: Event): void {
    const select = event.target;
    if (!(select instanceof HTMLSelectElement)) return;
    const template = TEMPLATES.find((entry) => entry.label === select.value);
    if (!template) return;
    const { category } = this.basics.controls;
    const { systemInstructions } = this.instructions.controls;
    if (!category.dirty && !category.value) {
      category.setValue(template.category);
      category.markAsDirty();
    }
    if (!systemInstructions.dirty && !systemInstructions.value) {
      systemInstructions.setValue(template.instructions);
      systemInstructions.markAsDirty();
    }
    select.value = '';
  }

  protected go(target: number, heading: HTMLElement): void {
    if (this.busy() || this.createdId()) return;
    if (target > this.step()) {
      const invalid = this.firstInvalidStep(target);
      if (invalid !== -1) {
        this.showStep(invalid, heading);
        return;
      }
    }
    this.showStep(target, heading);
  }

  protected async submit(heading: HTMLElement): Promise<void> {
    if (this.busy() || this.step() !== REVIEW) return;
    const createdId = this.createdId();
    if (createdId) {
      await this.openAgent(createdId);
      return;
    }
    const invalid = this.firstInvalidStep(REVIEW);
    if (invalid !== -1) {
      this.showStep(invalid, heading);
      return;
    }
    const basics = this.basics.getRawValue();
    const model = this.model.getRawValue();
    const personality = toPersonalityPayload(this.personality.getRawValue());
    const payload: CreateAgent = {
      ...toUpdateAgent(basics),
      name: basics.name.trim(),
      config: {
        ...toInstructionsPayload(this.instructions.getRawValue()),
        ...(model.model ? toModelPayload(model, this.models.catalog()) : {}),
        tone: personality.tone,
        voice: { ...toVoicePayload(this.voice.getRawValue()), ...personality.voice },
        appearance: toAppearancePayload(this.appearance.getRawValue()),
      },
      deployment: toDeploymentPayload(this.deployment.getRawValue()),
    };

    this.error.set(null);
    this.busy.set(true);
    let agent: AgentDetail;
    try {
      agent = await firstValueFrom(this.api.create(payload));
    } catch (error: unknown) {
      this.error.set(apiErrorMessage(error, 'Could not create the agent. Your edits are still here.'));
      this.busy.set(false);
      return;
    }
    if (this.destroyRef.destroyed) return;
    this.createdId.set(agent.id);
    this.toast.success('Agent created', agent.name);
    await this.openAgent(agent.id);
  }

  private async openAgent(id: string): Promise<void> {
    this.error.set(null);
    this.busy.set(true);
    try {
      if (await this.router.navigate(['/agents', id])) return;
    } catch {
      // The agent already exists. Retrying should only open its page.
    }
    this.error.set('The agent was created. Open it again or find it in the agents list.');
    this.busy.set(false);
  }

  private firstInvalidStep(before: number): number {
    // The model step can be passed when no models loaded: the server default applies.
    const index = this.forms.slice(0, before).findIndex((form) =>
      form.invalid && (form !== this.model || !!this.models.catalog()?.text.length),
    );
    this.validationError.set(index !== -1);
    if (index !== -1) this.forms[index].markAllAsTouched();
    return index;
  }

  private showStep(target: number, heading: HTMLElement): void {
    this.step.set(target);
    this.furthest.update((current) => Math.max(current, target));
    heading.focus();
  }
}
