import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { AgentAvatar } from '../../../shared/ui/agent-avatar';
import { contrastInk } from '../../../shared/utils/format';
import type { AppearanceValue } from './agent-forms';

const RADIUS = { rounded: '18px', soft: '10px', square: '4px' } as const;
const WIDTH = { compact: 248, standard: 284, large: 320 } as const;

/** A small, faithful mock of the chat widget and the voice orb with the chosen appearance. */
@Component({
  selector: 'app-widget-preview',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [AgentAvatar],
  templateUrl: './widget-preview.html',
  styleUrl: './widget-preview.scss',
})
export class WidgetPreview {
  readonly appearance = input.required<AppearanceValue>();
  readonly agentName = input('Your agent');
  readonly avatarUrl = input<string | null>(null);
  readonly greeting = input<string | null>(null);

  protected readonly view = computed(() => {
    const a = this.appearance();
    const dark = a.theme === 'dark';
    const panelBg = a.background || (dark ? '#0f1a33' : '#ffffff');
    const panelInk = a.background ? contrastInk(a.background) === '#ffffff' ? '#eef2ff' : '#1d2742' : dark ? '#e6ecff' : '#1d2742';
    const panelIsDark = panelInk === '#eef2ff' || panelInk === '#e6ecff';
    return {
      name: a.displayName.trim() || this.agentName() || 'Your agent',
      subtitle: a.welcomeMessage.trim() || 'Usually replies in a few seconds',
      primary: a.primaryColor,
      secondary: a.secondaryColor,
      primaryInk: contrastInk(a.primaryColor),
      panelBg,
      panelInk,
      assistantBubble: panelIsDark ? 'rgba(255,255,255,0.08)' : '#f1f4fb',
      inputBg: panelIsDark ? 'rgba(255,255,255,0.06)' : '#f6f7fc',
      line: panelIsDark ? 'rgba(255,255,255,0.1)' : '#e6e9f2',
      radius: RADIUS[a.bubbleStyle],
      width: WIDTH[a.size],
      left: a.position === 'bottom-left',
      launcher: a.launcherLabel.trim(),
      branding: a.showBranding ? a.brandingText.trim() || 'Powered by DIWA' : null,
      orbStyle: a.orbStyle,
      auto: a.theme === 'auto',
    };
  });

  protected readonly greetingText = computed(() => this.greeting()?.trim() || 'Hi! How can I help you today?');
}
