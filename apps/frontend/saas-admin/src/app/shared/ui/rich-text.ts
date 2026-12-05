import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { parseMarkdown } from '../utils/markdown';

/** Renders assistant text with a safe markdown subset (text bindings only, no innerHTML). */
@Component({
  selector: 'app-rich-text',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgTemplateOutlet],
  host: { class: 'rich-text block' },
  template: `
    @for (block of blocks(); track $index) {
      @switch (block.kind) {
        @case ('h') {
          <p class="rt-h"><ng-container *ngTemplateOutlet="inline; context: { $implicit: block.inlines }" /></p>
        }
        @case ('code') {
          <pre class="rt-pre"><code>{{ block.text }}</code></pre>
        }
        @case ('ul') {
          <ul class="rt-ul">
            @for (item of block.items; track $index) {
              <li><ng-container *ngTemplateOutlet="inline; context: { $implicit: item }" /></li>
            }
          </ul>
        }
        @case ('ol') {
          <ol class="rt-ol" [start]="block.start">
            @for (item of block.items; track $index) {
              <li><ng-container *ngTemplateOutlet="inline; context: { $implicit: item }" /></li>
            }
          </ol>
        }
        @default {
          <p class="rt-p"><ng-container *ngTemplateOutlet="inline; context: { $implicit: block.inlines }" /></p>
        }
      }
    }
    <ng-template #inline let-items>
      @for (token of items; track $index) {
        @switch (token.kind) {
          @case ('strong') {
            <strong>{{ token.text }}</strong>
          }
          @case ('em') {
            <em>{{ token.text }}</em>
          }
          @case ('code') {
            <code class="kbd-inline">{{ token.text }}</code>
          }
          @case ('link') {
            <a [href]="token.href" target="_blank" rel="noopener noreferrer" class="link-signal underline">{{ token.text }}</a>
          }
          @default {
            {{ token.text }}
          }
        }
      }
    </ng-template>
  `,
  styles: `
    :host { overflow-wrap: anywhere; }
    .rt-p { white-space: pre-line; margin: 0 0 0.6em; }
    .rt-h { font-weight: 700; margin: 0.4em 0 0.4em; }
    .rt-ul, .rt-ol { margin: 0 0 0.6em; padding-left: 1.25em; }
    .rt-ul { list-style: disc; }
    .rt-ol { list-style: decimal; }
    .rt-ul li, .rt-ol li { margin: 0.15em 0; }
    .rt-pre { margin: 0 0 0.6em; padding: 0.75em 0.9em; border-radius: 0.5rem; background: #0b1530; color: #dbe5ff;
      font-size: 0.8125rem; overflow-x: auto; white-space: pre; }
    :host > :last-child { margin-bottom: 0; }
  `,
})
export class RichText {
  readonly text = input('');
  protected readonly blocks = computed(() => parseMarkdown(this.text()));
}
