import { HttpEventType } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, DestroyRef, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormArray, FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { filter, firstValueFrom, map, tap, type Subscription } from 'rxjs';
import { apiErrorMessage } from '../../../core/http/api-error';
import { ConfirmService } from '../../../core/ui/confirm.service';
import { ToastService } from '../../../core/ui/toast.service';
import { KnowledgeApi } from '../../../shared/api/knowledge-api';
import type { FaqItem, KnowledgeSearchResult, KnowledgeSource, KnowledgeType, UpdateKnowledgeSource } from '../../../shared/models';
import { FileSizePipe, NumberPipe } from '../../../shared/pipes/format.pipes';
import { EmptyState } from '../../../shared/ui/empty-state';
import { ErrorState } from '../../../shared/ui/error-state';
import { Skeleton } from '../../../shared/ui/skeleton';
import { StatusPill } from '../../../shared/ui/status-pill';
import type { DraftDocument } from '../../../shared/utils/documents';
import { DocumentPicker } from '../shared/document-picker';
import { formSignals } from '../../../shared/utils/form-state';
import { KNOWLEDGE_STATUS, KNOWLEDGE_TYPE, RETRIEVAL_MODE } from '../../../shared/utils/labels';
import { AgentDetailState } from './agent-detail.state';

const SOURCE_TYPES: KnowledgeType[] = ['TEXT', 'FAQ', 'URL'];

function faqForm(item: FaqItem = { question: '', answer: '' }) {
  return new FormGroup({
    question: new FormControl(item.question, { nonNullable: true, validators: [Validators.maxLength(1000)] }),
    answer: new FormControl(item.answer, { nonNullable: true, validators: [Validators.maxLength(5000)] }),
  });
}

interface SourceEditor {
  type: KnowledgeType;
  original?: KnowledgeSource;
}

@Component({
  selector: 'app-agent-knowledge',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DocumentPicker, ReactiveFormsModule, FileSizePipe, NumberPipe, EmptyState, ErrorState, Skeleton, StatusPill],
  host: { '(window:beforeunload)': 'beforeUnload($event)' },
  templateUrl: './agent-knowledge.html',
})
export class AgentKnowledge {
  private readonly api = inject(KnowledgeApi);
  protected readonly detail = inject(AgentDetailState);
  private readonly confirm = inject(ConfirmService);
  private readonly toast = inject(ToastService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly agentId = computed(() => this.detail.agent()?.id);
  private listRequest?: Subscription;
  private pollTimer?: ReturnType<typeof setTimeout>;

  protected readonly sourceTypes = SOURCE_TYPES;
  protected readonly types = KNOWLEDGE_TYPE;
  protected readonly statuses = KNOWLEDGE_STATUS;
  protected readonly retrievalModes = RETRIEVAL_MODE;
  protected readonly documents = inject(ActivatedRoute).snapshot.data['tab'] === 'documents';
  protected readonly picker = viewChild(DocumentPicker);
  protected readonly queue = signal<readonly DraftDocument[]>([]);
  protected readonly uploadErrors = signal<string[]>([]);
  protected readonly sources = signal<KnowledgeSource[]>([]);
  protected readonly loading = signal(true);
  protected readonly listError = signal<string | null>(null);
  protected readonly pending = computed(() => this.sources().some(({ status }) => status === 'PENDING' || status === 'PROCESSING'));
  protected readonly editor = signal<SourceEditor | null>(null);
  protected readonly visible = computed(() => this.sources().filter((s) =>
    this.documents ? s.type === 'FILE' || s.type === 'TEXT' : s.type !== 'FILE',
  ));
  protected readonly uploadProgress = signal<number | null>(null);
  protected readonly editorError = signal<string | null>(null);
  protected readonly working = signal<string | null>(null);
  protected readonly form = new FormGroup({
    name: new FormControl('', { nonNullable: true, validators: [Validators.maxLength(200)] }),
    content: new FormControl('', { nonNullable: true, validators: [Validators.maxLength(500_000)] }),
    url: new FormControl('', { nonNullable: true, validators: [Validators.maxLength(2000)] }),
    enabled: new FormControl(true, { nonNullable: true }),
    items: new FormArray<ReturnType<typeof faqForm>>([]),
  });
  private readonly formState = formSignals(this.form);
  protected readonly query = new FormControl('', { nonNullable: true });
  protected readonly searching = signal(false);
  protected readonly searchResult = signal<KnowledgeSearchResult | null>(null);
  protected readonly searchError = signal<string | null>(null);

  constructor() {
    effect(() => {
      if (this.agentId()) untracked(() => this.refresh());
    });
    this.destroyRef.onDestroy(() => {
      this.listRequest?.unsubscribe();
      clearTimeout(this.pollTimer);
    });
  }

  hasUnsavedChanges(): boolean {
    return !this.detail.deleted() && (!!this.queue().length || !!this.picker()?.unsaved() || (!!this.editor() && this.formState.dirty()));
  }

  protected beforeUnload(event: BeforeUnloadEvent): void {
    if (!this.hasUnsavedChanges()) return;
    event.preventDefault();
    event.returnValue = '';
  }

  protected refresh(background = false): void {
    const id = this.agentId();
    if (!id || this.destroyRef.destroyed) return;
    clearTimeout(this.pollTimer);
    this.listRequest?.unsubscribe();
    if (!background) {
      this.loading.set(true);
      this.listError.set(null);
    }
    this.listRequest = this.api.list(id).subscribe({
      next: (sources) => {
        this.setSources(id, sources);
        this.loading.set(false);
        this.listError.set(null);
        this.schedulePoll();
      },
      error: (err: unknown) => {
        this.loading.set(false);
        this.listError.set(apiErrorMessage(err, 'Could not load the knowledge sources.'));
        this.schedulePoll();
      },
    });
  }

  protected add(type: KnowledgeType): void {
    if (!this.working() && !this.editor()) this.openEditor(type);
  }

  protected async edit(source: KnowledgeSource): Promise<void> {
    const id = this.agentId();
    if (!id || this.working() || this.editor()) return;
    this.working.set(source.id);
    try {
      const full = await firstValueFrom(this.api.get(id, source.id).pipe(takeUntilDestroyed(this.destroyRef)));
      this.openEditor(full.type, full);
    } catch (err) {
      if (!this.destroyRef.destroyed) this.toast.error('Could not open the source', apiErrorMessage(err));
    } finally {
      this.working.set(null);
    }
  }

  protected async closeEditor(): Promise<void> {
    if (this.working()) return;
    if (this.hasUnsavedChanges()) {
      const confirmed = await this.confirm.confirm({
        title: 'Discard source changes?',
        message: 'The edits to this source will be lost.',
        confirmLabel: 'Discard changes',
        cancelLabel: 'Keep editing',
      });
      if (!confirmed) return;
    }
    this.editor.set(null);
  }

  protected addFaq(): void {
    const items = this.form.controls.items;
    if (items.length >= 500) return;
    items.push(faqForm());
    items.markAsDirty();
  }

  protected removeFaq(index: number): void {
    const items = this.form.controls.items;
    if (items.length <= 1) return;
    items.removeAt(index);
    items.markAsDirty();
  }

  protected async upload(): Promise<void> {
    const id = this.agentId();
    if (!id || this.working() || this.detail.busy() || !this.queue().length) return;
    this.working.set('upload');
    this.detail.busy.set(true);
    this.uploadErrors.set([]);
    try {
      for (const item of this.queue()) {
        if (this.destroyRef.destroyed || this.agentId() !== id) break;
        this.uploadProgress.set(null);
        try {
          const source = item.file
            ? await firstValueFrom(this.api.uploadFile(id, item.file).pipe(
              tap((event) => {
                if (event.type === HttpEventType.UploadProgress && event.total) {
                  this.uploadProgress.set(Math.round((event.loaded / event.total) * 100));
                }
              }),
              filter((event) => event.type === HttpEventType.Response),
              map((event) => event.body),
            ))
            : await firstValueFrom(this.api.createText(id, item.name, item.content));
          if (this.destroyRef.destroyed || this.agentId() !== id) break;
          if (source) this.setSources(id, [source, ...this.sources().filter((s) => s.id !== source.id)]);
          this.queue.update((items) => items.filter((d) => d.id !== item.id));
        } catch (err) {
          this.uploadErrors.update((errors) => [...errors, item.name + ' — ' + apiErrorMessage(err, 'Upload failed.')]);
        }
      }
      if (!this.queue().length) this.toast.success('Documents added');
      this.refresh(true);
    } finally {
      this.working.set(null);
      this.detail.busy.set(false);
    }
  }

  protected async save(): Promise<void> {
    const id = this.agentId();
    const editor = this.editor();
    if (!id || !editor || this.working() || this.detail.busy()) return;
    const value = this.form.getRawValue();
    const validation = this.validate(editor, value);
    if (validation) {
      this.editorError.set(validation);
      return;
    }

    this.working.set('save');
    this.detail.busy.set(true);
    this.editorError.set(null);
    this.uploadProgress.set(null);
    try {
      const source = await this.saveSource(id, editor, value);
      if (this.destroyRef.destroyed || this.agentId() !== id) return;
      this.editor.set(null);
      if (source) {
        this.replaceSource(id, source);
        this.toast.success(editor.original ? 'Knowledge source saved' : 'Knowledge source added');
      }
    } catch (err) {
      this.editorError.set(apiErrorMessage(err, 'Could not save the knowledge source.'));
    } finally {
      this.working.set(null);
      this.detail.busy.set(false);
    }
  }

  protected async reprocess(source: KnowledgeSource): Promise<void> {
    const id = this.agentId();
    if (!id || this.working() || this.editor() || this.detail.busy()) return;
    this.working.set(source.id);
    this.detail.busy.set(true);
    try {
      const updated = await firstValueFrom(this.api.reprocess(id, source.id));
      if (!this.destroyRef.destroyed && this.agentId() === id) this.replaceSource(id, updated);
      this.toast.success('Source queued for processing');
    } catch (err) {
      this.toast.error('Could not reprocess the source', apiErrorMessage(err));
    } finally {
      this.working.set(null);
      this.detail.busy.set(false);
    }
  }

  protected async remove(source: KnowledgeSource): Promise<void> {
    const id = this.agentId();
    if (!id || this.working() || this.editor() || this.detail.busy()) return;
    this.working.set(source.id);
    this.detail.busy.set(true);
    try {
      const confirmed = await this.confirm.confirm({
        title: `Delete ${source.name}?`,
        message: 'This removes the source and its indexed content from the agent.',
        confirmLabel: 'Delete source',
        tone: 'danger',
      });
      if (!confirmed) return;
      await firstValueFrom(this.api.remove(id, source.id));
      if (!this.destroyRef.destroyed && this.agentId() === id) {
        this.listRequest?.unsubscribe();
        this.setSources(id, this.sources().filter(({ id }) => id !== source.id));
        this.refresh(true);
      }
      this.toast.success('Knowledge source deleted');
    } catch (err) {
      this.toast.error('Could not delete the source', apiErrorMessage(err));
    } finally {
      this.working.set(null);
      this.detail.busy.set(false);
    }
  }

  protected async search(): Promise<void> {
    const id = this.agentId();
    const query = this.query.value.trim();
    if (!id || !query || this.searching()) return;
    this.searching.set(true);
    this.searchError.set(null);
    this.searchResult.set(null);
    try {
      const result = await firstValueFrom(this.api.search(id, query).pipe(takeUntilDestroyed(this.destroyRef)));
      this.searchResult.set(result);
    } catch (err) {
      if (!this.destroyRef.destroyed) this.searchError.set(apiErrorMessage(err, 'Could not search the knowledge base.'));
    } finally {
      this.searching.set(false);
    }
  }

  private setSources(id: string, sources: KnowledgeSource[]): void {
    this.sources.set(sources);
    this.detail.setKnowledgeStats(id, sources);
  }

  private replaceSource(id: string, source: KnowledgeSource): void {
    this.listRequest?.unsubscribe();
    const sources = this.sources();
    const existing = sources.some((item) => item.id === source.id);
    this.setSources(id, existing
      ? sources.map((item) => item.id === source.id ? source : item)
      : [source, ...sources]);
    this.refresh(true);
  }

  private schedulePoll(): void {
    if (this.pending()) this.pollTimer = setTimeout(() => this.refresh(true), 3000);
  }

  private openEditor(type: KnowledgeType, original?: KnowledgeSource): void {
    this.form.controls.items.clear();
    if (type === 'FAQ') {
      const items = original?.items;
      for (const item of items?.length ? items : [{ question: '', answer: '' }]) {
        this.form.controls.items.push(faqForm(item));
      }
    }
    this.form.reset({
      name: original?.name ?? '',
      url: original?.sourceUrl ?? '',
      content: original?.content ?? '',
      enabled: original?.enabled ?? true,
      items: original?.items ?? (type === 'FAQ' ? [{ question: '', answer: '' }] : []),
    });
    this.editorError.set(null);
    this.uploadProgress.set(null);
    this.editor.set({ type, original });
  }

  private validate(editor: SourceEditor, value: ReturnType<typeof this.form.getRawValue>): string | null {
    const nameRequired = editor.original || editor.type === 'TEXT' || editor.type === 'FAQ';
    if (nameRequired && !value.name.trim()) return 'Enter a name for the source.';
    if (this.form.invalid) return 'Check that each field is within its character limit.';
    switch (editor.type) {
      case 'TEXT':
        return value.content.trim() ? null : 'Enter the text to index.';
      case 'FAQ':
        return value.items.every(({ question, answer }) => question.trim() && answer.trim())
          ? null : 'Complete the question and answer in each item.';
      case 'URL':
        try {
          const url = new URL(value.url.trim());
          if (url.protocol === 'https:' || url.protocol === 'http:') return null;
        } catch {
          // The same message covers missing or invalid URLs.
        }
        return 'Enter a full HTTP or HTTPS page URL.';
      case 'FILE':
        return null;
    }
  }

  private async saveSource(id: string, editor: SourceEditor, value: ReturnType<typeof this.form.getRawValue>): Promise<KnowledgeSource | null> {
    const name = value.name.trim();
    const url = value.url.trim();
    const items = value.items.map(({ question, answer }) => ({ question: question.trim(), answer: answer.trim() }));
    const original = editor.original;
    if (original) {
      const update: UpdateKnowledgeSource = {};
      if (name !== original.name) update.name = name;
      if (value.enabled !== original.enabled) update.enabled = value.enabled;
      if (editor.type === 'TEXT' && value.content !== original.content) update.content = value.content;
      if (editor.type === 'FAQ' && JSON.stringify(items) !== JSON.stringify(original.items)) update.items = items;
      if (editor.type === 'URL' && url !== original.sourceUrl) update.url = url;
      return Object.keys(update).length ? firstValueFrom(this.api.update(id, original.id, update)) : null;
    }

    switch (editor.type) {
      case 'TEXT':
        return firstValueFrom(this.api.createText(id, name, value.content));
      case 'FAQ':
        return firstValueFrom(this.api.createFaq(id, name, items));
      case 'URL':
        return firstValueFrom(this.api.createUrl(id, url, name || undefined));
      case 'FILE':
        return null;
    }
  }
}
