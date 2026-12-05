import { ChangeDetectionStrategy, Component } from '@angular/core';
import { AboutSection } from './sections/about-section/about-section';
import { AiSolutionsSection } from './sections/ai-solutions-section/ai-solutions-section';
import { ContactSection } from './sections/contact-section/contact-section';
import { CredentialsSection } from './sections/credentials-section/credentials-section';
import { HeroSection } from './sections/hero-section/hero-section';
import { ProjectsSection } from './sections/projects-section/projects-section';
import { SkillsSection } from './sections/skills-section/skills-section';

/** The one-page portfolio, in reading order. */
@Component({
  selector: 'app-home-page',
  imports: [HeroSection, AboutSection, SkillsSection, ProjectsSection, AiSolutionsSection, CredentialsSection, ContactSection],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-hero-section />
    <app-about-section />
    <app-skills-section />
    <app-projects-section />
    <app-ai-solutions-section />
    <app-credentials-section />
    <app-contact-section />
  `,
  styles: `
    :host {
      display: block;
    }
  `,
})
export class HomePage {}
