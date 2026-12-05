import { ChangeDetectionStrategy, Component, DestroyRef, afterNextRender, inject, signal } from '@angular/core';
import { NAV_LINKS, PROFILE } from '../data/profile.data';

/** Sticky header: translucent once scrolled, highlights the section in view, mobile menu. */
@Component({
  selector: 'app-site-nav',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './site-nav.html',
  styleUrl: './site-nav.scss',
  host: { '(document:keydown.escape)': 'close()' },
})
export class SiteNav {
  protected readonly profile = PROFILE;
  protected readonly links = NAV_LINKS.filter((l) => l.id !== 'contact');
  protected readonly allLinks = NAV_LINKS;
  protected readonly scrolled = signal(false);
  protected readonly menuOpen = signal(false);
  protected readonly active = signal<string | null>(null);

  constructor() {
    const destroyRef = inject(DestroyRef);

    afterNextRender(() => {
      const onScroll = () => this.scrolled.set(window.scrollY > 12);
      onScroll();
      window.addEventListener('scroll', onScroll, { passive: true });
      destroyRef.onDestroy(() => window.removeEventListener('scroll', onScroll));

      if (typeof IntersectionObserver === 'undefined') return;
      const ids = ['top', ...NAV_LINKS.map((l) => l.id)];
      const sections = ids
        .map((id) => document.getElementById(id))
        .filter((el): el is HTMLElement => !!el);
      const observer = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (entry.isIntersecting) this.active.set(entry.target.id === 'top' ? null : entry.target.id);
          }
        },
        // A section is "current" while it crosses a thin band just above the middle of the viewport.
        { rootMargin: '-38% 0px -58% 0px' },
      );
      sections.forEach((s) => observer.observe(s));
      destroyRef.onDestroy(() => observer.disconnect());
    });
  }

  protected toggle(): void {
    this.menuOpen.update((open) => !open);
  }

  protected close(): void {
    this.menuOpen.set(false);
  }
}
