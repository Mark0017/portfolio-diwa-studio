import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { SOCIAL_LINKS } from '../data/profile.data';

/** Icon buttons for the owner's social profiles (from profile.data.ts). */
@Component({
  selector: 'app-social-links',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.on-dark]': 'tone() === "dark"' },
  template: `
    <ul class="socials" [attr.aria-label]="label()">
      @for (link of links; track link.id) {
        <li>
          <a
            class="social"
            [href]="link.href"
            [attr.target]="link.id === 'email' ? null : '_blank'"
            [attr.rel]="link.id === 'email' ? null : 'noopener noreferrer'"
            [attr.aria-label]="link.label"
            [attr.title]="link.label"
          >
            <i class="bi" [class]="link.icon" aria-hidden="true"></i>
          </a>
        </li>
      }
    </ul>
  `,
  styles: `
    :host { display: block; }
    .socials { display: flex; flex-wrap: wrap; gap: 0.5rem; margin: 0; padding: 0; list-style: none; }
    .social {
      display: grid; place-items: center; width: 2.5rem; height: 2.5rem; border-radius: 0.75rem;
      border: 1px solid var(--pf-line); background: #fff; color: var(--pf-ink); font-size: 1.05rem;
      transition: color .2s, border-color .2s, transform .2s, background-color .2s;
    }
    .social:hover { color: var(--pf-blue); border-color: color-mix(in srgb, var(--pf-blue) 45%, transparent); transform: translateY(-2px); }
    :host(.on-dark) .social { background: rgb(255 255 255 / 0.04); border-color: rgb(255 255 255 / 0.12); color: #c9d3ea; }
    :host(.on-dark) .social:hover { color: #fff; border-color: var(--pf-teal); }
    @media (prefers-reduced-motion: reduce) { .social:hover { transform: none; } }
  `,
})
export class SocialLinks {
  readonly tone = input<'light' | 'dark'>('light');
  readonly label = input('Social profiles');
  protected readonly links = SOCIAL_LINKS;
}
