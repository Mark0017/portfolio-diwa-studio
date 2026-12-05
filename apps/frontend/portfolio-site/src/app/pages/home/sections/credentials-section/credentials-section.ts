import { ChangeDetectionStrategy, Component } from '@angular/core';
import { ACHIEVEMENTS, CODING_JOURNEY_START, EDUCATION, EVENTS } from '../../../../shared/data/profile.data';
import { Reveal } from '../../../../shared/directives/reveal';

/** Education, achievements and training/events. */
@Component({
  selector: 'app-credentials-section',
  imports: [Reveal],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './credentials-section.html',
  styleUrl: './credentials-section.scss',
})
export class CredentialsSection {
  protected readonly education = EDUCATION;
  protected readonly journeyStart = CODING_JOURNEY_START;
  protected readonly achievements = ACHIEVEMENTS;
  protected readonly events = EVENTS;
}
