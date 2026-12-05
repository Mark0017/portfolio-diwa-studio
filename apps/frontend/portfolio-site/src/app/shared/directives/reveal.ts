import { Directive, ElementRef, afterNextRender, inject, input, numberAttribute, DestroyRef } from '@angular/core';

/**
 * Scroll reveal: adds the global `fx-reveal` class and, once the element enters the viewport,
 * `fx-in`. Reduced-motion users (and browsers without IntersectionObserver) see content at once.
 *
 *   <div appReveal [revealDelay]="120">...</div>
 */
@Directive({
  selector: '[appReveal]',
  host: { class: 'fx-reveal', '[style.--reveal-delay.ms]': 'revealDelay()' },
})
export class Reveal {
  readonly revealDelay = input(0, { transform: numberAttribute });

  constructor() {
    const el = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    const destroyRef = inject(DestroyRef);

    afterNextRender(() => {
      const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      if (reduce || typeof IntersectionObserver === 'undefined') {
        el.classList.add('fx-in');
        return;
      }
      const observer = new IntersectionObserver(
        (entries) => {
          if (entries.some((e) => e.isIntersecting)) {
            el.classList.add('fx-in');
            observer.disconnect();
          }
        },
        { rootMargin: '0px 0px -8% 0px', threshold: 0.08 },
      );
      observer.observe(el);
      destroyRef.onDestroy(() => observer.disconnect());
    });
  }
}
