import { ChangeDetectionStrategy, Component } from '@angular/core';
import { SITE_STACK, SKILL_GROUPS, SKILL_ICONS } from '../../../../shared/data/profile.data';
import { Reveal } from '../../../../shared/directives/reveal';

@Component({
  selector: 'app-skills-section',
  imports: [Reveal],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './skills-section.html',
  styleUrl: './skills-section.scss',
})
export class SkillsSection {
  protected readonly groups = SKILL_GROUPS;
  protected readonly stack = SITE_STACK;

  protected iconFor(skill: string, fallback: string): string {
    return SKILL_ICONS[skill] ?? fallback;
  }
}
