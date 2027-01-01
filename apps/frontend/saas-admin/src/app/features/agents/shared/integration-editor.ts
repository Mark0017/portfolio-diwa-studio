import { NgTemplateOutlet } from '@angular/common';
import { afterNextRender, ChangeDetectionStrategy, Component, computed, ElementRef, inject, Injector, input, signal, viewChild } from '@angular/core';
import { FormControl, FormGroup, FormRecord, ReactiveFormsModule, Validators } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { apiErrorMessage } from '../../../core/http/api-error';
import { ConfirmService } from '../../../core/ui/confirm.service';
import { IntegrationsApi } from '../../../shared/api/integrations-api';
import type {
  GoogleAccess,
  GoogleCalendar,
  GoogleStatus,
  Integration,
  IntegrationDraft,
  IntegrationProvider,
  IntegrationTest,
} from '../../../shared/models';
import { EmptyState } from '../../../shared/ui/empty-state';
import { ErrorState } from '../../../shared/ui/error-state';
import { Skeleton } from '../../../shared/ui/skeleton';
import { StatusPill } from '../../../shared/ui/status-pill';
import { formSignals } from '../../../shared/utils/form-state';
import { GoogleAccount, GoogleConnect } from './google-account';
import { accessFields, googleProblem, neededAccess, sheetLink, signInMessage, toggleDay, visibleFields, WEEKDAYS } from './integration-fields';

/** Where the integrations live: in the wizard's memory, or on an agent through the API. */
export interface IntegrationStore {
  /** `original` is the integration being edited, if any. Its blank secrets keep their value. */
  save(draft: IntegrationDraft, original: Integration | null): Promise<void>;
  test(draft: IntegrationDraft, original: Integration | null): Promise<IntegrationTest>;
  setEnabled(item: Integration, enabled: boolean): Promise<void>;
  remove(item: Integration): Promise<void>;
}

const MAX_INTEGRATIONS = 10;
/** Remembers, while the owner is on Google's page, what they were doing here. */
const RETURN_KEY = 'google-sign-in';

/** How a Google sign-in ended, from the address Google's redirect led to. */
export interface GoogleReturn {
  result: string;
  access: string | null;
}

interface Editing {
  provider: IntegrationProvider;
  original: Integration | null;
}

/** Lists an agent's integrations and adds, edits, checks and removes them. */
@Component({
  selector: 'app-integration-editor',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgTemplateOutlet, ReactiveFormsModule, EmptyState, ErrorState, GoogleAccount, GoogleConnect, Skeleton, StatusPill],
  templateUrl: './integration-editor.html',
})
export class IntegrationEditor {
  private readonly api = inject(IntegrationsApi);
  private readonly confirm = inject(ConfirmService);
  private readonly injector = inject(Injector);
  private readonly heading = viewChild<ElementRef<HTMLElement>>('heading');

  readonly items = input.required<readonly Integration[]>();
  readonly store = input.required<IntegrationStore>();
  /** The agent whose tab this is; null while it is being created. Google needs a tab to return to. */
  readonly agentId = input<string | null>(null);
  readonly googleReturn = input<GoogleReturn | null>(null);

  protected readonly max = MAX_INTEGRATIONS;
  protected readonly providers = signal<IntegrationProvider[] | null>(null);
  protected readonly loadError = signal<string | null>(null);
  protected readonly google = signal<GoogleStatus | null>(null);
  protected readonly calendars = signal<GoogleCalendar[] | null>(null);
  protected readonly weekdays = WEEKDAYS;
  protected readonly timeZones = Intl.supportedValuesOf('timeZone');
  protected readonly groups = computed(() => {
    const providers = this.providers() ?? [];
    return [...new Set(providers.map((p) => p.category))].map((category) => ({
      category,
      providers: providers.filter((p) => p.category === category),
    }));
  });

  protected readonly picking = signal(false);
  protected readonly editing = signal<Editing | null>(null);
  protected readonly working = signal<string | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly result = signal<IntegrationTest | null>(null);
  /** What happened with Google, shown above whatever is open. */
  protected readonly notice = signal<IntegrationTest | null>(null);

  protected readonly form = new FormGroup({
    name: new FormControl('', { nonNullable: true, validators: [Validators.maxLength(80)] }),
    whenToUse: new FormControl('', { nonNullable: true, validators: [Validators.maxLength(500)] }),
    settings: new FormRecord<FormControl<string>>({}),
  });
  private readonly formState = formSignals(this.form);
  /** Something was typed that is not in the list yet. */
  readonly unsaved = computed(() => !!this.editing() && this.formState.dirty());

  private readonly settings = computed(() => this.formState.value().settings as Record<string, string>);
  /** What stands between the open integration and Google. */
  protected readonly problemWithGoogle = computed(() => {
    const provider = this.editing()?.provider;
    return provider ? googleProblem(this.google(), neededAccess(provider, this.settings())) : null;
  });
  /** Until Google allows access, only the choice that decides what to ask for is shown. */
  protected readonly fields = computed(() => {
    const provider = this.editing()?.provider;
    if (!provider) return [];
    return this.problemWithGoogle() ? accessFields(provider) : visibleFields(provider, this.settings());
  });

  constructor() {
    void this.load();
  }

  protected async load(): Promise<void> {
    this.loadError.set(null);
    try {
      const [providers] = await Promise.all([firstValueFrom(this.api.providers()), this.loadGoogle()]);
      this.providers.set(providers);
      this.resume();
    } catch (error) {
      this.loadError.set(apiErrorMessage(error, 'Could not load the integrations.'));
    }
  }

  /** The other apps work without Google, so a failure here only shows on Google's own. */
  protected async loadGoogle(): Promise<void> {
    this.google.set(await firstValueFrom(this.api.google()).catch(() => null));
  }

  /** Back from Google: says how it went and opens what the owner was adding. */
  private resume(): void {
    const { result = null, access = null } = this.googleReturn() ?? {};
    const outcome = signInMessage(result);
    if (!outcome) return;
    this.reopen(access);
    // Last, because opening something clears the message.
    this.notice.set(outcome);
  }

  private reopen(access: string | null): void {
    const opened = sessionStorage.getItem(RETURN_KEY);
    sessionStorage.removeItem(RETURN_KEY);
    const provider = this.providers()?.find((p) => p.google === access || p.fields.some((f) => f.options.some((o) => o.google === access)));
    if (!provider || !opened) return;
    const original = this.items().find((item) => item.id === opened && item.provider === provider.id) ?? null;
    if (opened !== 'new' && !original) return;
    this.open(provider, original);
    for (const field of accessFields(provider)) {
      const chosen = field.options.find((o) => o.google === access);
      if (!chosen) continue;
      const control = this.form.controls.settings.controls[field.key];
      control.setValue(chosen.value);
      control.markAsDirty();
    }
  }

  /** Leaves for Google's page. `from` is the integration being edited, 'new', or null when only reconnecting. */
  protected async connectGoogle(access: GoogleAccess | null | undefined, from: string | null): Promise<void> {
    const agentId = this.agentId();
    if (!agentId || !access) return;
    this.notice.set(null);
    await this.work('google', async () => {
      const { url } = await firstValueFrom(this.api.connectGoogle(agentId, access));
      if (from) sessionStorage.setItem(RETURN_KEY, from);
      else sessionStorage.removeItem(RETURN_KEY);
      // This choice is made again on return, so the browser only has to warn about anything else that was typed.
      this.form.controls.settings.markAsPristine();
      window.location.assign(url);
    });
  }

  protected connectOpen(): void {
    const editing = this.editing();
    if (editing) void this.connectGoogle(neededAccess(editing.provider, this.settings()), editing.original?.id ?? 'new');
  }

  protected async disconnectGoogle(): Promise<void> {
    if (this.working()) return;
    const confirmed = await this.confirm.confirm({
      title: 'Disconnect Google?',
      message: 'Your agents can no longer use your calendar, email or expense sheet until you connect again. Your events and sheets stay in Google.',
      confirmLabel: 'Disconnect',
      tone: 'danger',
    });
    if (!confirmed) return;
    await this.work('google', async () => {
      const { revoked } = await firstValueFrom(this.api.disconnectGoogle());
      this.calendars.set(null);
      await this.loadGoogle();
      this.notice.set(
        revoked
          ? { ok: true, message: 'Google is disconnected.' }
          : { ok: false, message: 'Google is disconnected here, but Google could not be told. Remove the access at myaccount.google.com/permissions as well.' },
      );
    });
  }

  private async loadCalendars(): Promise<void> {
    if (this.calendars()) return;
    // The main calendar can still be chosen without the list.
    const calendars = await firstValueFrom(this.api.googleCalendars()).catch(() => null);
    if (calendars) this.calendars.set(calendars);
  }

  /** The calendars to choose from, always including the one that is saved. */
  protected calendarChoices(value: string): Array<{ id: string; name: string }> {
    const known = this.calendars() ?? [];
    return known.some((c) => c.id === value) ? known : [{ id: value, name: value === 'primary' ? 'My main calendar' : value }, ...known];
  }

  protected valueOf(key: string): string {
    return this.settings()[key] ?? '';
  }

  protected hasDay(key: string, day: number): boolean {
    return this.valueOf(key).split(',').includes(String(day));
  }

  protected setDay(key: string, day: number, input: HTMLInputElement): void {
    const control = this.form.controls.settings.controls[key];
    control.setValue(toggleDay(control.value, day, input.checked));
    control.markAsDirty();
  }

  /** Whether a saved integration has lost Google. Not said when the server could not tell. */
  protected cannotReachGoogle(item: Integration): boolean {
    const provider = this.provider(item.provider);
    return !!provider && !!this.google() && !!googleProblem(this.google(), neededAccess(provider, item.settings));
  }

  protected readonly sheetLink = sheetLink;

  protected provider(id: string): IntegrationProvider | undefined {
    return this.providers()?.find((p) => p.id === id);
  }

  protected pick(): void {
    this.notice.set(null);
    this.picking.set(true);
    this.focusHeading();
  }

  protected open(provider: IntegrationProvider, original: Integration | null = null): void {
    const settings = this.form.controls.settings;
    for (const key of Object.keys(settings.controls)) settings.removeControl(key);
    for (const field of provider.fields.filter((f) => !f.managed)) {
      const value = original?.settings[field.key] ?? field.default;
      settings.addControl(field.key, new FormControl(field.secret ? '' : value, { nonNullable: true, validators: [Validators.maxLength(2000)] }));
    }
    this.form.controls.name.setValue(original?.name ?? provider.name);
    this.form.controls.whenToUse.setValue(original?.whenToUse ?? provider.whenToUse);
    this.form.markAsPristine();
    this.error.set(null);
    this.result.set(null);
    this.notice.set(null);
    this.picking.set(false);
    this.editing.set({ provider, original });
    if (provider.fields.some((f) => f.type === 'calendar') && !this.problemWithGoogle()) void this.loadCalendars();
    this.focusHeading();
  }

  protected async close(): Promise<void> {
    if (this.working()) return;
    if (this.unsaved()) {
      const discard = await this.confirm.confirm({
        title: 'Discard what you entered?',
        message: 'This integration has changes that are not saved.',
        confirmLabel: 'Discard',
        cancelLabel: 'Keep editing',
      });
      if (!discard) return;
    }
    this.editing.set(null);
    this.picking.set(false);
    this.focusHeading();
  }

  protected async save(): Promise<void> {
    await this.submit('save', async (draft, original) => {
      await this.store().save(draft, original);
      this.editing.set(null);
      this.notice.set(null);
      this.focusHeading();
    });
  }

  protected async test(): Promise<void> {
    await this.submit('test', async (draft, original) => {
      this.result.set(await this.store().test(draft, original));
    });
  }

  protected async setEnabled(item: Integration, input: HTMLInputElement): Promise<void> {
    const enabled = input.checked;
    await this.work(item.id, () => this.store().setEnabled(item, enabled));
    // Shows the real state again when the change could not be saved.
    if (this.error()) input.checked = item.enabled;
  }

  protected async remove(item: Integration): Promise<void> {
    if (this.working()) return;
    const confirmed = await this.confirm.confirm({
      title: `Remove ${item.name}?`,
      message: this.provider(item.provider)?.google
        ? 'The agent can no longer use it. Everything in your Google account stays as it is.'
        : 'The agent can no longer use it, and its saved key is deleted.',
      confirmLabel: 'Remove',
      tone: 'danger',
    });
    if (confirmed) await this.work(item.id, () => this.store().remove(item));
  }

  private async submit(name: string, action: (draft: IntegrationDraft, original: Integration | null) => Promise<void>): Promise<void> {
    const editing = this.editing();
    if (!editing) return;
    this.result.set(null);
    const problem = this.problem(editing);
    this.error.set(problem);
    if (problem) return;
    const { name: title, whenToUse, settings } = this.form.getRawValue();
    const asked = new Set(visibleFields(editing.provider, settings).map((f) => f.key));
    const draft: IntegrationDraft = {
      provider: editing.provider.id,
      name: title.trim(),
      whenToUse: whenToUse.trim(),
      enabled: editing.original?.enabled ?? true,
      settings: Object.fromEntries(Object.entries(settings).filter(([key]) => asked.has(key)).map(([key, value]) => [key, value.trim()])),
    };
    await this.work(name, () => action(draft, editing.original));
  }

  private problem({ provider, original }: Editing): string | null {
    const { name, whenToUse, settings } = this.form.getRawValue();
    if (this.problemWithGoogle()) return 'Connect Google first.';
    const missing = visibleFields(provider, settings).find((f) => !f.optional && !settings[f.key].trim() && !original?.savedSecrets.includes(f.key));
    if (missing) return `Enter the ${missing.label}.`;
    if (!name.trim()) return 'Enter a name.';
    if (!whenToUse.trim()) return 'Say when the agent should use it.';
    return this.form.invalid ? 'One of the fields is too long.' : null;
  }

  private async work(name: string, action: () => Promise<void>): Promise<void> {
    if (this.working()) return;
    this.working.set(name);
    this.error.set(null);
    try {
      await action();
    } catch (error) {
      this.error.set(apiErrorMessage(error, 'Could not save the integration.'));
    } finally {
      this.working.set(null);
    }
  }

  private focusHeading(): void {
    afterNextRender(() => this.heading()?.nativeElement.focus(), { injector: this.injector });
  }
}
