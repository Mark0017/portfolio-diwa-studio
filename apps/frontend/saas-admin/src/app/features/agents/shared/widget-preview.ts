import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { AgentAvatar } from '../../../shared/ui/agent-avatar';
import { contrastInk } from '../../../shared/utils/format';
import type { AppearanceValue } from './agent-forms';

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
  readonly voiceEnabled = input(false);

  protected readonly view = computed(() => {
    const a = this.appearance();
    const dark = a.theme === 'dark';
    const panelBg = a.background || (dark ? '#0f1a33' : '#ffffff');
    const panelInk = a.background ? contrastInk(a.background) === '#ffffff' ? '#eef2ff' : '#1d2742' : dark ? '#e6ecff' : '#1d2742';
    const panelIsDark = panelInk === '#eef2ff' || panelInk === '#e6ecff';
    const name = a.displayName.trim() || this.agentName() || 'Your agent';
    const voice = this.voiceEnabled();
    return {
      name,
      hint: voice ? 'Tap the mic to talk, or type a message below.' : 'Type a message below to get started.',
      questions: a.suggestedQuestions.map((q) => q.trim()).filter(Boolean),
      gradient: `linear-gradient(135deg, ${a.secondaryColor}, ${a.primaryColor})`,
      subtitle: a.welcomeMessage.trim() || 'Usually replies in a few seconds',
      primary: a.primaryColor,
      secondary: a.secondaryColor,
      primaryInk: contrastInk(a.primaryColor),
      panelBg,
      panelInk,
      inputBg: panelIsDark ? 'rgba(255,255,255,0.06)' : '#f6f7fc',
      line: panelIsDark ? 'rgba(255,255,255,0.1)' : '#e6e9f2',
      width: WIDTH[a.size],
      left: a.position === 'bottom-left',
      launcher: a.launcherLabel.trim() || `${voice ? 'Talk to' : 'Chat with'} ${name}`,
      branding: a.showBranding ? a.brandingText.trim() || 'Powered by DIWA' : null,
      orbStyle: a.orbStyle,
      auto: a.theme === 'auto',
    };
  });
}
