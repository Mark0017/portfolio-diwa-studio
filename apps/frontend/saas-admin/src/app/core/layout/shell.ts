import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { filter, map } from 'rxjs';
import { environment } from '../../../environments/environment';
import { BrandMark } from '../../shared/ui/brand-mark';
import { initials } from '../../shared/utils/format';
import { AuthService } from '../auth/auth.service';
import { InboxStore } from '../state/inbox.store';
import { AppTitleStrategy } from '../ui/title.strategy';

interface NavItem {
  path: string;
  label: string;
  icon: string;
}

const SECTIONS: Record<string, { label: string; path: string }> = {
  dashboard: { label: 'Dashboard', path: '/dashboard' },
  agents: { label: 'Agents', path: '/agents' },
  conversations: { label: 'Conversations', path: '/conversations' },
  inbox: { label: 'Inbox', path: '/inbox' },
  system: { label: 'System status', path: '/system' },
};

@Component({
  selector: 'app-shell',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterOutlet, RouterLink, RouterLinkActive, BrandMark],
  templateUrl: './shell.html',
  styleUrl: './shell.scss',
  host: {
    '(document:keydown.escape)': 'closeAll()',
    '(document:click)': 'onDocumentClick($event)',
  },
})
export class Shell {
  protected readonly auth = inject(AuthService);
  protected readonly inbox = inject(InboxStore);
  private readonly router = inject(Router);
  private readonly titles = inject(AppTitleStrategy);

  protected readonly nav: NavItem[] = [
    { path: '/dashboard', label: 'Dashboard', icon: 'bi-grid-1x2' },
    { path: '/agents', label: 'Agents', icon: 'bi-robot' },
    { path: '/conversations', label: 'Conversations', icon: 'bi-chat-square-text' },
    { path: '/inbox', label: 'Inbox', icon: 'bi-inbox' },
    { path: '/system', label: 'System status', icon: 'bi-activity' },
  ];

  protected readonly navOpen = signal(false);
  protected readonly menuOpen = signal(false);
  protected readonly apiHost = hostOf(environment.apiUrl);

  private readonly url = toSignal(
    this.router.events.pipe(
      filter((e): e is NavigationEnd => e instanceof NavigationEnd),
      map((e) => e.urlAfterRedirects),
    ),
    { initialValue: this.router.url },
  );

  protected readonly section = computed(() => {
    const segment = this.url().split(/[/?#]/)[1] ?? '';
    return SECTIONS[segment] ?? { label: this.titles.pageTitle() || 'DIWA', path: '/dashboard' };
  });
  protected readonly detail = this.titles.detail;
  protected readonly userInitials = computed(() => initials(this.auth.displayName()));

  constructor() {
    this.inbox.refresh();
    this.router.events.pipe(filter((e) => e instanceof NavigationEnd)).subscribe(() => {
      this.navOpen.set(false);
      this.menuOpen.set(false);
    });
  }

  protected toggleNav(): void {
    this.navOpen.update((open) => !open);
    if (this.navOpen()) setTimeout(() => document.querySelector<HTMLElement>('#sidebar a')?.focus());
  }

  protected closeAll(): void {
    this.navOpen.set(false);
    this.menuOpen.set(false);
  }

  protected toggleMenu(event: Event): void {
    event.stopPropagation();
    this.menuOpen.update((open) => !open);
  }

  protected onDocumentClick(event: Event): void {
    if (!this.menuOpen()) return;
    const target = event.target as HTMLElement | null;
    if (!target?.closest('[data-user-menu]')) this.menuOpen.set(false);
  }

  protected signOut(): void {
    void this.auth.signOut('signed-out');
  }
}

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}
