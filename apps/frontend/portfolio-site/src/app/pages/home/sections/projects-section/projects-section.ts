import { NgOptimizedImage, NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component } from '@angular/core';
import { GITHUB_PROFILE, PROJECTS, type Project } from '../../../../shared/data/profile.data';
import { Reveal } from '../../../../shared/directives/reveal';

@Component({
  selector: 'app-projects-section',
  imports: [NgOptimizedImage, NgTemplateOutlet, Reveal],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './projects-section.html',
  styleUrl: './projects-section.scss',
})
export class ProjectsSection {
  protected readonly github = GITHUB_PROFILE;
  protected readonly featured = PROJECTS.find((p) => p.featured) ?? PROJECTS[0];
  protected readonly others = PROJECTS.filter((p) => p !== this.featured);

  /** A link to a repository (owner/repo) rather than a GitHub profile. */
  protected isRepo(project: Project): boolean {
    try {
      return new URL(project.githubUrl).pathname.split('/').filter(Boolean).length >= 2;
    } catch {
      return false;
    }
  }
}
