import { afterNextRender, ChangeDetectionStrategy, Component, DestroyRef, ElementRef, inject, Injector, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule, Validators, type AbstractControl } from '@angular/forms';
import { Router } from '@angular/router';
import { firstValueFrom, lastValueFrom } from 'rxjs';
import type { HasUnsavedChanges } from '../../../core/auth/guards';
import { apiErrorMessage } from '../../../core/http/api-error';
import { ModelCatalogStore } from '../../../core/state/model-catalog.store';
import { ToastService } from '../../../core/ui/toast.service';
import { AgentsApi } from '../../../shared/api/agents-api';
import { IntegrationsApi } from '../../../shared/api/integrations-api';
import { KnowledgeApi } from '../../../shared/api/knowledge-api';
import type { AgentDetail, CreateAgent, Integration } from '../../../shared/models';
import { ErrorState } from '../../../shared/ui/error-state';
import { PageHeader } from '../../../shared/ui/page-header';
import { StatusPill } from '../../../shared/ui/status-pill';
import type { DraftDocument } from '../../../shared/utils/documents';
import { slugify } from '../../../shared/utils/format';
import {
  createBasicsForm,
  createInstructionsForm,
  createPersonalityForm,
  languageLabel,
  toInstructionsPayload,
  toPersonalityPayload,
  toUpdateAgent,
} from '../shared/agent-forms';
import { BasicsFields } from '../shared/basics-fields';
import { DocumentPicker } from '../shared/document-picker';
import { InstructionsFields } from '../shared/instructions-fields';
import { IntegrationEditor, type IntegrationStore } from '../shared/integration-editor';
import { PersonalityFields } from '../shared/personality-fields';
import { AgentSetup, setupTasks } from './agent-setup';

/** The model, voice behaviour, look and deployment start from the API's defaults (see AgentsService.create). */
const STEPS = ['Basics', 'Personality', 'Instructions', 'Documents', 'Integrations', 'Review'] as const;
const REVIEW = STEPS.length - 1;

@Component({
  selector: 'app-agent-create',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    PageHeader,
    ErrorState,
    StatusPill,
    BasicsFields,
    PersonalityFields,
    InstructionsFields,
    DocumentPicker,
    IntegrationEditor,
  ],
  templateUrl: './agent-create.html',
  host: { '(window:beforeunload)': 'beforeUnload($event)' },
})
export class AgentCreate implements HasUnsavedChanges {
  private readonly api = inject(AgentsApi);
  private readonly knowledgeApi = inject(KnowledgeApi);
  private readonly integrationsApi = inject(IntegrationsApi);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  protected readonly models = inject(ModelCatalogStore);

  protected readonly steps = STEPS;
  protected readonly review = REVIEW;
  protected readonly step = signal(0);
  protected readonly furthest = signal(0);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly validationError = signal<string | null>(null);
  protected readonly createdId = signal<string | null>(null);

  protected readonly basics = createBasicsForm();
  protected readonly personality = createPersonalityForm();
  protected readonly instructions = createInstructionsForm();
  /** Facts to answer from. Saved as the agent's first knowledge source. */
  protected readonly knowledge = new FormControl('', { nonNullable: true, validators: [Validators.maxLength(500_000)] });
  protected readonly documents = signal<readonly DraftDocument[]>([]);
  protected readonly integrations = signal<readonly Integration[]>([]);
  /** Saves the last three once the agent exists. */
  protected readonly setup = signal<AgentSetup | null>(null);
  protected readonly languageLabel = languageLabel;

  private readonly documentPicker = viewChild(DocumentPicker);
  private readonly integrationEditor = viewChild(IntegrationEditor);
  private readonly forms: readonly AbstractControl[][] = [[this.basics], [this.personality], [this.instructions, this.knowledge]];
  private leaving = false;

  /** Integrations stay in this page's memory, keys included, until the agent is created. */
  protected readonly integrationStore: IntegrationStore = {
    save: async (draft, original) => {
      const settings = this.withSavedSecrets(draft.settings, original);
      await firstValueFrom(this.integrationsApi.check(draft.provider, settings));
      const item: Integration = {
        ...draft,
        settings,
        id: original?.id ?? crypto.randomUUID(),
        savedSecrets: Object.keys(settings).filter((key) => settings[key]),
        needsSetup: false,
        lastUsedAt: null,
        lastError: null,
      };
      this.integrations.update((items) => (original ? items.map((other) => (other.id === item.id ? item : other)) : [...items, item]));
    },
    test: (draft, original) => firstValueFrom(this.integrationsApi.test(draft.provider, this.withSavedSecrets(draft.settings, original))),
    setEnabled: async (item, enabled) =>
      this.integrations.update((items) => items.map((other) => (other.id === item.id ? { ...other, enabled } : other))),
    remove: async (item) => this.integrations.update((items) => items.filter(({ id }) => id !== item.id)),
  };

  constructor() {
    this.models.ensure();
    const { name, slug } = this.basics.controls;
    name.valueChanges.pipe(takeUntilDestroyed()).subscribe((value) => {
      if (!slug.dirty) slug.setValue(slugify(value).replace(/-$/, ''));
    });
  }

  hasUnsavedChanges(): boolean {
    if (this.leaving) return false;
    if (this.createdId()) return !!this.setup();
    return this.forms.flat().some((form) => form.dirty) || !!this.documents().length || !!this.integrations().length || this.unfinishedEntry() !== null;
  }

  protected beforeUnload(event: BeforeUnloadEvent): void {
    if (this.hasUnsavedChanges()) event.preventDefault();
  }

  protected go(target: number, heading: HTMLElement): void {
    if (this.busy() || this.createdId()) return;
    const unfinished = this.unfinishedEntry();
    if (unfinished) {
      this.validationError.set(unfinished);
      return;
    }
    this.validationError.set(null);
    if (target > this.step()) {
      const invalid = this.firstInvalidStep(target);
      if (invalid !== -1) {
        this.showProblem(invalid, heading);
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
      this.showProblem(invalid, heading);
      return;
    }
    const basics = this.basics.getRawValue();
    const personality = toPersonalityPayload(this.personality.getRawValue());
    const payload: CreateAgent = {
      ...toUpdateAgent(basics),
      name: basics.name.trim(),
      config: {
        ...toInstructionsPayload(this.instructions.getRawValue()),
        ...personality,
      },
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
    const tasks = setupTasks(
      agent.id,
      { knowledge: this.knowledge.value, documents: this.documents(), integrations: this.integrations() },
      {
        addText: (id, name, content) => firstValueFrom(this.knowledgeApi.createText(id, name, content)),
        uploadFile: (id, file) => lastValueFrom(this.knowledgeApi.uploadFile(id, file)),
        addIntegration: (id, draft) => firstValueFrom(this.integrationsApi.create(id, draft)),
      },
    );
    if (tasks.length) this.setup.set(new AgentSetup(tasks));
    await this.finish(agent.id);
  }

  /** Tries again what could not be saved. The agent itself is never created twice. */
  protected async retry(): Promise<void> {
    const id = this.createdId();
    if (id && !this.busy()) await this.finish(id);
  }

  private async finish(id: string): Promise<void> {
    this.busy.set(true);
    const complete = (await this.setup()?.run()) ?? true;
    if (this.destroyRef.destroyed) return;
    if (complete) await this.openAgent(id);
    else this.busy.set(false);
  }

  private async openAgent(id: string): Promise<void> {
    this.error.set(null);
    this.busy.set(true);
    this.leaving = true;
    try {
      if (await this.router.navigate(['/agents', id])) return;
    } catch {
      // The agent already exists. Retrying should only open its page.
    }
    this.leaving = false;
    this.error.set('The agent was created. Open it again or find it in the agents list.');
    this.busy.set(false);
  }

  /** Something typed into a small form that has not been added yet and would be lost. */
  private unfinishedEntry(): string | null {
    if (this.documentPicker()?.unsaved()) return 'Add the note you are writing, or cancel it, to continue.';
    if (this.integrationEditor()?.unsaved()) return 'Add the integration you are setting up, or cancel it, to continue.';
    return null;
  }

  private withSavedSecrets(settings: Integration['settings'], original: Integration | null): Integration['settings'] {
    const kept = (original?.savedSecrets ?? []).filter((key) => !settings[key]).map((key) => [key, original?.settings[key] ?? '']);
    return { ...settings, ...Object.fromEntries(kept) };
  }

  private firstInvalidStep(before: number): number {
    const index = this.forms.slice(0, before).findIndex((forms) => forms.some((form) => form.invalid));
    this.validationError.set(index === -1 ? null : 'Complete the required fields and correct invalid values to continue.');
    if (index !== -1) for (const form of this.forms[index]) form.markAllAsTouched();
    return index;
  }

  /** Goes to a step and to its first field with a problem, unfolding it when it is folded away. */
  private showProblem(step: number, heading: HTMLElement): void {
    this.showStep(step, heading);
    afterNextRender(
      () => {
        const field = this.host.nativeElement.querySelector<HTMLElement>('[aria-invalid="true"]');
        field?.closest('details')?.setAttribute('open', '');
        field?.focus();
      },
      { injector: this.injector },
    );
  }

  private showStep(target: number, heading: HTMLElement): void {
    this.step.set(target);
    this.furthest.update((current) => Math.max(current, target));
    heading.focus();
  }
}
