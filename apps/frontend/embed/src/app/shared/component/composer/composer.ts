import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  afterRenderEffect,
  computed,
  input,
  model,
  output,
  viewChild,
} from '@angular/core';
import { composerAction } from '../../utils/voice-chat';
import { Icon } from '../icon/icon';

const MAX_HEIGHT = 132;

/** Auto-growing message field. Enter sends, Shift+Enter adds a line, Stop cancels a reply. */
@Component({
  selector: 'app-composer',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon],
  host: { class: 'block' },
  template: `
    <div class="diwa-composer" [class.is-disabled]="disabled()">
      <label for="diwa-message" class="sr-only">Message {{ agentName() }}</label>
      <textarea
        #field
        id="diwa-message"
        rows="1"
        class="diwa-composer__field"
        [value]="value()"
        [placeholder]="placeholder()"
        [disabled]="disabled()"
        [attr.maxlength]="maxChars()"
        [attr.aria-describedby]="showCounter() ? 'diwa-counter' : null"
        enterkeyhint="send"
        autocomplete="off"
        (input)="onInput($event)"
        (keydown)="onKeydown($event)"
      ></textarea>

      @if (action() === 'stop') {
        <button type="button" class="diwa-composer__btn is-stop" aria-label="Stop the reply" title="Stop" (click)="stop.emit()">
          <app-icon name="stop" [size]="18" />
        </button>
      } @else if (action() === 'mic') {
        <button
          type="button"
          class="diwa-composer__btn is-mic"
          [attr.aria-label]="'Talk to ' + agentName()"
          title="Talk"
          [disabled]="disabled()"
          (click)="mic.emit()"
        >
          <app-icon name="mic" [size]="18" />
        </button>
      } @else {
        <button
          type="button"
          class="diwa-composer__btn"
          aria-label="Send message"
          title="Send"
          [disabled]="!canSend()"
          (click)="submit()"
        >
          <app-icon name="send" [size]="15" />
        </button>
      }
    </div>
    @if (showCounter()) {
      <p id="diwa-counter" class="diwa-counter" [class.is-full]="remaining() <= 0">
        {{ count() }} / {{ maxChars() }}
        <span class="sr-only">characters used</span>
      </p>
    }
  `,
})
export class Composer {
  readonly value = model('');
  readonly maxChars = input(2000);
  readonly sending = input(false);
  readonly disabled = input(false);
  /** Typing is fine but sending has to wait, e.g. while a voice conversation connects. */
  readonly holdSend = input(false);
  readonly agentName = input('the assistant');
  readonly placeholder = input('Write a message…');
  /** The agent can talk: an empty box offers the mic instead of send. */
  readonly voiceAvailable = input(false);
  /** A voice conversation is running. */
  readonly voiceActive = input(false);
  readonly send = output<string>();
  readonly stop = output<void>();
  readonly mic = output<void>();

  private readonly field = viewChild.required<ElementRef<HTMLTextAreaElement>>('field');

  protected readonly count = computed(() => this.value().length);
  protected readonly remaining = computed(() => this.maxChars() - this.count());
  protected readonly showCounter = computed(() => this.count() >= Math.floor(this.maxChars() * 0.8));
  protected readonly action = computed(() =>
    composerAction({
      sending: this.sending(),
      hasText: !!this.value().trim(),
      voiceAvailable: this.voiceAvailable(),
      voiceActive: this.voiceActive(),
    }),
  );
  protected readonly canSend = computed(
    () => !!this.value().trim() && !this.sending() && !this.disabled() && !this.holdSend() && this.remaining() >= 0,
  );

  constructor() {
    // Grow with the content up to MAX_HEIGHT, then scroll.
    afterRenderEffect({
      mixedReadWrite: () => {
        this.value();
        const el = this.field().nativeElement;
        el.style.height = 'auto';
        el.style.height = `${Math.min(el.scrollHeight, MAX_HEIGHT)}px`;
        el.style.overflowY = el.scrollHeight > MAX_HEIGHT ? 'auto' : 'hidden';
      },
    });
  }

  focus(): void {
    this.field().nativeElement.focus({ preventScroll: true });
  }

  protected onInput(event: Event): void {
    this.value.set((event.target as HTMLTextAreaElement).value);
  }

  protected onKeydown(event: KeyboardEvent): void {
    if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return;
    event.preventDefault();
    this.submit();
  }

  protected submit(): void {
    if (!this.canSend()) return;
    this.send.emit(this.value().trim());
  }
}
