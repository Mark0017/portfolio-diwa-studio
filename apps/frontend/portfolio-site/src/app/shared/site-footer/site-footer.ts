import { NgOptimizedImage } from '@angular/common';
import { ChangeDetectionStrategy, Component } from '@angular/core';
import { FOOTER, NAV_LINKS, PROFILE, SITE_STACK } from '../data/profile.data';
import { SocialLinks } from '../social-links/social-links';

@Component({
  selector: 'app-site-footer',
  imports: [NgOptimizedImage, SocialLinks],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './site-footer.html',
  styleUrl: './site-footer.scss',
})
export class SiteFooter {
  protected readonly profile = PROFILE;
  protected readonly blurb = FOOTER.blurb;
  protected readonly links = NAV_LINKS;
  protected readonly stack = SITE_STACK.skills;
  protected readonly year = new Date().getFullYear();
}
