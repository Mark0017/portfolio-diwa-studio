import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { finalize } from 'rxjs';
import { apiErrorMessage } from '../../core/http/api-error';
import { SystemApi } from '../../shared/api/system-api';
import type { HealthReport } from '../../shared/models';
import { DateTimePipe } from '../../shared/pipes/format.pipes';
import { ErrorState } from '../../shared/ui/error-state';
import { PageHeader } from '../../shared/ui/page-header';
import { Skeleton } from '../../shared/ui/skeleton';
import { StatusPill } from '../../shared/ui/status-pill';
import type { Tone } from '../../shared/utils/labels';

type Check = 'database' | 'gemini' | 'storage' | 'auth';

const INTEGRATIONS = [
  {
    key: 'database',
    name: 'Database',
    icon: 'bi-database',
    description: 'PostgreSQL connectivity',
  },
  {
    key: 'gemini',
    name: 'Gemini',
    icon: 'bi-stars',
    description: 'Agent model configuration',
  },
  {
    key: 'storage',
    name: 'Storage',
    icon: 'bi-folder2-open',
    description: 'File storage configuration',
  },
  {
    key: 'auth',
    name: 'Authentication',
    icon: 'bi-shield-lock',
    description: 'Admin sign-in configuration',
  },
] as const;

const CHECK_STATUS: Record<HealthReport[Check], { label: string; tone: Tone }> =
  {
    up: { label: 'Reachable', tone: 'live' },
    down: { label: 'Unreachable', tone: 'danger' },
    configured: { label: 'Configured', tone: 'info' },
    'not-configured': { label: 'Not configured', tone: 'warn' },
  };

@Component({
  selector: 'app-system-status',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DateTimePipe, ErrorState, PageHeader, Skeleton, StatusPill],
  templateUrl: './system-status.html',
})
export class SystemStatus {
  private readonly api = inject(SystemApi);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly report = signal<HealthReport | null>(null);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly integrations = INTEGRATIONS;
  protected readonly checkStatus = CHECK_STATUS;

  constructor() {
    this.load();
  }

  protected load(): void {
    if (this.loading()) return;
    this.loading.set(true);
    this.error.set(null);
    this.api
      .health()
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => this.loading.set(false)),
      )
      .subscribe({
        next: (report) => this.report.set(report),
        error: (err: unknown) =>
          this.error.set(
            apiErrorMessage(err, 'Could not check system status.'),
          ),
      });
  }
}
