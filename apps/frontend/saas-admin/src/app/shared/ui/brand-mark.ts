import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

/**
 * The DIWA mark, cropped from the brand banner (the banner's white ground becomes the tile).
 * Mark area in the 1344x756 source: x 90-590, y 128-628.
 */
@Component({
  selector: 'app-brand-mark',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <img
      src="images/diwa-banner.png"
      alt=""
      class="pointer-events-none absolute max-w-none select-none"
      [style.width.px]="width()"
      [style.left.px]="offsetX()"
      [style.top.px]="offsetY()"
    />
  `,
  host: {
    class: 'relative inline-block shrink-0 overflow-hidden bg-white',
    'aria-hidden': 'true',
    '[style.width.px]': 'size()',
    '[style.height.px]': 'size()',
    '[style.border-radius.px]': 'size() * 0.3',
  },
})
export class BrandMark {
  readonly size = input(40);
  private readonly scale = computed(() => (this.size() * 0.86) / 500);
  private readonly pad = computed(() => this.size() * 0.07);
  protected readonly width = computed(() => 1344 * this.scale());
  protected readonly offsetX = computed(() => this.pad() - 90 * this.scale());
  protected readonly offsetY = computed(() => this.pad() - 128 * this.scale());
}
