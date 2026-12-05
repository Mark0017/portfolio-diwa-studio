import { Injectable, inject, signal } from '@angular/core';
import { apiErrorMessage } from '../http/api-error';
import { AgentsApi } from '../../shared/api/agents-api';
import type { ModelCatalog, ModelInfo } from '../../shared/models';

/** Model, voice and language options, loaded once per session. */
@Injectable({ providedIn: 'root' })
export class ModelCatalogStore {
  private readonly api = inject(AgentsApi);
  readonly catalog = signal<ModelCatalog | null>(null);
  readonly error = signal<string | null>(null);
  readonly loading = signal(false);

  ensure(): void {
    if (this.catalog() || this.loading()) return;
    this.loading.set(true);
    this.error.set(null);
    this.api.models().subscribe({
      next: (catalog) => {
        this.catalog.set(catalog);
        this.loading.set(false);
      },
      error: (err: unknown) => {
        this.error.set(apiErrorMessage(err, 'Could not load the model list.'));
        this.loading.set(false);
      },
    });
  }

  textModel(id: string | null | undefined): ModelInfo | undefined {
    return this.catalog()?.text.find((m) => m.id === id);
  }

  liveModel(id: string | null | undefined): ModelInfo | undefined {
    return this.catalog()?.live.find((m) => m.id === id);
  }
}
