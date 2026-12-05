import { ChangeDetectionStrategy, Component } from '@angular/core';
import { ABOUT, PROFILE } from '../../../../shared/data/profile.data';
import { Reveal } from '../../../../shared/directives/reveal';

@Component({
  selector: 'app-about-section',
  imports: [Reveal],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './about-section.html',
  styleUrl: './about-section.scss',
})
export class AboutSection {
  protected readonly about = ABOUT;
  protected readonly profile = PROFILE;

  protected isStrong(run: string | { readonly strong: string }): boolean {
    return typeof run !== 'string';
  }

  protected plain(run: string | { readonly strong: string }): string {
    return typeof run === 'string' ? run : run.strong;
  }
}
