import { NgOptimizedImage } from '@angular/common';
import { ChangeDetectionStrategy, Component } from '@angular/core';
import { PROFILE } from '../../../../shared/data/profile.data';
import { SocialLinks } from '../../../../shared/social-links/social-links';
import { HeroAssistant } from '../hero-assistant/hero-assistant';

@Component({
  selector: 'app-hero-section',
  imports: [NgOptimizedImage, SocialLinks, HeroAssistant],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './hero-section.html',
  styleUrl: './hero-section.scss',
})
export class HeroSection {
  protected readonly profile = PROFILE;
  /** The name set on two lines: given names, then surname. */
  protected readonly nameLines = splitName(PROFILE.name);
}

function splitName(name: string): string[] {
  const words = name.trim().split(/\s+/);
  return words.length > 1 ? [words.slice(0, -1).join(' '), words[words.length - 1]] : words;
}
