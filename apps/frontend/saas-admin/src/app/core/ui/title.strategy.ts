import { Injectable, inject, signal } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { TitleStrategy, type RouterStateSnapshot } from '@angular/router';

/** Sets the document title and exposes the current page title for the top bar. */
@Injectable({ providedIn: 'root' })
export class AppTitleStrategy extends TitleStrategy {
  private readonly title = inject(Title);
  readonly pageTitle = signal('');
  /** Extra breadcrumb (e.g. the agent name on agent pages). */
  readonly detail = signal<string | null>(null);

  override updateTitle(snapshot: RouterStateSnapshot): void {
    const title = this.buildTitle(snapshot) ?? '';
    this.pageTitle.set(title);
    this.apply();
  }

  setDetail(detail: string | null): void {
    this.detail.set(detail);
    this.apply();
  }

  private apply(): void {
    const parts = [this.detail(), this.pageTitle()].filter(Boolean);
    this.title.setTitle(parts.length ? `${parts.join(' - ')} | DIWA AI Agents` : 'DIWA AI Agents');
  }
}
