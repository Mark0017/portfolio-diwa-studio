import { ChangeDetectionStrategy, Component, computed, input, model, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { FileSizePipe } from '../../../shared/pipes/format.pipes';
import { ACCEPTED_FILES, addFiles, DOCUMENT_TYPES, MAX_DOCUMENTS, type DraftDocument } from '../../../shared/utils/documents';
import { formSignals } from '../../../shared/utils/form-state';

/** Shared by the creation wizard and the Documents tab. */
@Component({
  selector: 'app-document-picker',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, FileSizePipe],
  templateUrl: './document-picker.html',
})
export class DocumentPicker {
  readonly existingAgent = input(false);
  readonly disabled = input(false);
  readonly documents = model.required<readonly DraftDocument[]>();

  protected readonly accepted = ACCEPTED_FILES;
  protected readonly types = DOCUMENT_TYPES;
  protected readonly max = MAX_DOCUMENTS;
  protected readonly full = computed(() => this.documents().length >= MAX_DOCUMENTS);
  protected readonly dragging = signal(false);
  protected readonly problems = signal<string[]>([]);
  readonly writing = signal(false);
  protected readonly noteError = signal<string | null>(null);
  protected readonly note = new FormGroup({
    name: new FormControl('', { nonNullable: true, validators: [Validators.maxLength(200)] }),
    content: new FormControl('', { nonNullable: true, validators: [Validators.maxLength(500_000)] }),
  });
  private readonly noteState = formSignals(this.note);
  /** A note was started and is not in the list yet. */
  readonly unsaved = computed(() => this.writing() && !!this.noteState.value().content?.trim());

  protected choose(input: HTMLInputElement): void {
    this.add(Array.from(input.files ?? []));
    input.value = '';
  }

  protected drop(event: DragEvent): void {
    event.preventDefault();
    this.dragging.set(false);
    if (this.disabled() || this.full()) return;
    this.add(Array.from(event.dataTransfer?.files ?? []));
  }

  protected dragOver(event: DragEvent): void {
    event.preventDefault();
    this.dragging.set(!this.disabled() && !this.full());
  }

  protected remove(id: string): void {
    this.documents.update((documents) => documents.filter((d) => d.id !== id));
    this.problems.set([]);
  }

  protected addNote(): void {
    if (this.full()) return this.noteError.set('Remove a document first to make room for this note.');
    const { name, content } = this.note.getRawValue();
    if (!name.trim() || !content.trim()) {
      this.noteError.set('Enter a title and the text.');
      return;
    }
    if (this.note.invalid) {
      this.noteError.set('The title can have up to 200 characters and the text up to 500,000.');
      return;
    }
    this.documents.update((documents) => [...documents, { id: crypto.randomUUID(), name: name.trim(), content: content.trim() }]);
    this.closeNote();
  }

  protected closeNote(): void {
    this.note.reset();
    this.noteError.set(null);
    this.writing.set(false);
  }

  private add(files: File[]): void {
    const { documents, problems } = addFiles(this.documents(), files);
    this.documents.set(documents);
    this.problems.set(problems);
  }
}
