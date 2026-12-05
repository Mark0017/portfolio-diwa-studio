import { Injectable, signal } from '@angular/core';

export interface ConfirmOptions {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'danger' | 'primary';
  /** When set, the owner must type this exact text to enable the confirm button. */
  requireText?: string;
}

export interface ConfirmRequest extends ConfirmOptions {
  resolve: (confirmed: boolean) => void;
}

/** Opens the shared confirm dialog (<app-confirm-dialog>) and resolves with the choice. */
@Injectable({ providedIn: 'root' })
export class ConfirmService {
  readonly request = signal<ConfirmRequest | null>(null);

  confirm(options: ConfirmOptions): Promise<boolean> {
    this.request()?.resolve(false);
    return new Promise<boolean>((resolve) => {
      this.request.set({
        ...options,
        resolve: (confirmed) => {
          this.request.set(null);
          resolve(confirmed);
        },
      });
    });
  }
}
