import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import type { ChatMessage } from '../../models/interface/chat.interface';
import { renderMarkdown, toPlainText } from '../../utils/markdown';
import { Icon } from '../icon/icon';

/** One bubble in the conversation: visitor text, streamed assistant reply, typing or error state. */
@Component({
  selector: 'app-transcript-message',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon],
  host: { class: 'block' },
  template: `
    @let m = message();
    @if (m.role === 'user') {
      <div class="flex justify-end pl-10">
        <p class="diwa-bubble diwa-bubble--user whitespace-pre-wrap" [class.is-live]="m.preview">{{ m.text }}</p>
      </div>
    } @else {
      <div class="group flex flex-col items-start pr-8">
        @if (m.status === 'pending') {
          <div class="diwa-bubble diwa-bubble--agent diwa-typing">
            <span></span><span></span><span></span>
            <span class="sr-only">{{ agentName() }} is typing</span>
          </div>
        } @else {
          @if (m.text) {
            <div
              class="diwa-bubble diwa-bubble--agent diwa-md"
              [class.is-streaming]="m.status === 'streaming'"
              [innerHTML]="html()"
            ></div>
          }

          @if (m.status === 'error' && m.error) {
            <div class="diwa-bubble diwa-bubble--error mt-1 flex items-start gap-2">
              <app-icon name="alert" [size]="15" class="mt-0.5" />
              <div class="min-w-0">
                <p>{{ m.error.message }}</p>
                @if (m.error.retryable) {
                  <button type="button" class="diwa-link-btn mt-1" (click)="retry.emit(m.id)">Try again</button>
                }
              </div>
            </div>
          }

          @if (actions() && (m.status === 'done' || m.status === 'stopped')) {
            <div class="diwa-meta mt-1 flex min-h-6 items-center gap-2 pl-1 text-xs">
              @if (m.status === 'stopped') {
                <span>Stopped</span>
              }
              @if (m.partial) {
                <span>This reply may be incomplete.</span>
                <button type="button" class="diwa-link-btn" (click)="retry.emit(m.id)">Try again</button>
              }
              <button
                type="button"
                class="diwa-copy"
                [attr.aria-label]="copied() ? 'Copied' : 'Copy reply'"
                [title]="copied() ? 'Copied' : 'Copy'"
                (click)="copy()"
              >
                <app-icon [name]="copied() ? 'check' : 'copy'" [size]="13" />
              </button>
            </div>
          }
        }
      </div>
    }
  `,
})
export class TranscriptMessage {
  readonly message = input.required<ChatMessage>();
  readonly agentName = input('Assistant');
  /** Show the copy / retry row under finished replies (off for the greeting). */
  readonly actions = input(true);
  readonly retry = output<string>();

  protected readonly html = computed(() => renderMarkdown(this.message().text));
  protected readonly copied = signal(false);
  private copyTimer: ReturnType<typeof setTimeout> | undefined;

  protected async copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(toPlainText(this.message().text));
      this.copied.set(true);
      clearTimeout(this.copyTimer);
      this.copyTimer = setTimeout(() => this.copied.set(false), 1600);
    } catch {
      // Clipboard blocked by the host page's permissions policy: nothing useful to show.
    }
  }
}
