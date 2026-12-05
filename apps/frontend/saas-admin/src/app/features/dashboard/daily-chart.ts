import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';
import type { DailyPoint } from '../../shared/models';
import { compactNumber, formatNumber, formatShortDate } from '../../shared/utils/format';

type SeriesKey = 'conversations' | 'messages';

const SERIES: { key: SeriesKey; label: string; color: string }[] = [
  { key: 'conversations', label: 'Conversations', color: '#2f6fe0' },
  { key: 'messages', label: 'Messages', color: '#1fa883' },
];

const LEFT = 44;
const RIGHT = 40;
const PANEL_H = 92;
const GAP = 44;
const TOP = 26;

/** Rounds an axis maximum so the midpoint tick is a clean integer. */
function niceMax(max: number): number {
  if (max <= 0) return 4;
  const half = max / 2;
  const exponent = Math.floor(Math.log10(half));
  const base = 10 ** exponent;
  const steps = exponent <= 0 ? [1, 2, 3, 4, 5, 6, 8, 10] : [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10];
  const step = Math.max(1, (steps.find((s) => s * base >= half) ?? 10) * base);
  return step * 2;
}

/**
 * Daily conversations and messages as two small multiples sharing one time axis
 * (different scales, so never a dual-axis chart). Crosshair + tooltip on hover and arrow keys.
 */
@Component({
  selector: 'app-daily-chart',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './daily-chart.html',
  styleUrl: './daily-chart.scss',
})
export class DailyChart {
  readonly points = input.required<DailyPoint[]>();

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  protected readonly width = signal(640);
  protected readonly active = signal<number | null>(null);
  protected readonly showTable = signal(false);
  protected readonly height = TOP + PANEL_H * 2 + GAP + 30;
  protected readonly left = LEFT;

  constructor() {
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      const el = this.host.nativeElement;
      this.width.set(Math.max(280, el.clientWidth));
      const observer = new ResizeObserver(([entry]) => this.width.set(Math.max(280, Math.round(entry.contentRect.width))));
      observer.observe(el);
      destroyRef.onDestroy(() => observer.disconnect());
    });
  }

  private readonly xScale = computed(() => {
    const n = this.points().length;
    const inner = this.width() - LEFT - RIGHT;
    return (i: number) => LEFT + (n <= 1 ? inner / 2 : (i * inner) / (n - 1));
  });

  protected readonly panels = computed(() => {
    const pts = this.points();
    const x = this.xScale();
    return SERIES.map((s, index) => {
      const top = TOP + index * (PANEL_H + GAP);
      const values = pts.map((p) => p[s.key]);
      const max = niceMax(Math.max(0, ...values));
      const y = (v: number) => top + PANEL_H - (v / max) * PANEL_H;
      const line = values.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('');
      const baseline = top + PANEL_H;
      const area = values.length ? `${line}L${x(values.length - 1).toFixed(1)},${baseline}L${x(0).toFixed(1)},${baseline}Z` : '';
      const lastIndex = values.length - 1;
      return {
        ...s,
        top,
        baseline,
        line,
        area,
        total: values.reduce((a, b) => a + b, 0),
        ticks: [0, max / 2, max].map((v) => ({ y: y(v), label: compactNumber(v) })),
        last: lastIndex >= 0 ? { x: x(lastIndex), y: y(values[lastIndex]), label: compactNumber(values[lastIndex]) } : null,
        y,
        values,
      };
    });
  });

  protected readonly xLabels = computed(() => {
    const pts = this.points();
    const x = this.xScale();
    const every = this.width() < 520 ? Math.ceil(pts.length / 3) : this.width() < 760 ? 3 : 2;
    return pts
      .map((p, i) => ({ i, x: x(i), label: formatShortDate(p.date) }))
      .filter(({ i }) => i === pts.length - 1 || (pts.length - 1 - i) % every === 0);
  });

  protected readonly cursor = computed(() => {
    const i = this.active();
    const pts = this.points();
    if (i === null || !pts[i]) return null;
    const x = this.xScale()(i);
    const width = this.width();
    return {
      x,
      date: formatShortDate(pts[i].date),
      rows: this.panels().map((p) => ({ label: p.label, color: p.color, value: formatNumber(p.values[i]), y: p.y(p.values[i]) })),
      tooltipLeft: Math.min(Math.max(x - 80, 4), width - 164),
      flip: x > width - 180,
    };
  });

  protected readonly announcement = computed(() => {
    const c = this.cursor();
    return c ? `${c.date}: ${c.rows.map((r) => `${r.value} ${r.label.toLowerCase()}`).join(', ')}` : '';
  });

  protected onPointer(event: PointerEvent): void {
    const n = this.points().length;
    const svg = event.currentTarget;
    if (!n || !(svg instanceof SVGSVGElement)) return;
    const rect = svg.getBoundingClientRect();
    const px = event.clientX - rect.left;
    const inner = this.width() - LEFT - RIGHT;
    const i = n <= 1 ? 0 : Math.round(((px - LEFT) / inner) * (n - 1));
    this.active.set(Math.min(n - 1, Math.max(0, i)));
  }

  protected onKey(event: KeyboardEvent): void {
    const n = this.points().length;
    if (!n) return;
    const current = this.active() ?? n - 1;
    if (event.key === 'ArrowRight') this.active.set(Math.min(n - 1, current + 1));
    else if (event.key === 'ArrowLeft') this.active.set(Math.max(0, current - 1));
    else if (event.key === 'Home') this.active.set(0);
    else if (event.key === 'End') this.active.set(n - 1);
    else if (event.key === 'Escape') this.active.set(null);
    else return;
    event.preventDefault();
  }

  protected formatDate(date: string): string {
    return formatShortDate(date);
  }
}
