import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { EmptyState } from '../shared/ui/empty-state';

@Component({
  selector: 'app-not-found',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [EmptyState, RouterLink],
  template: `
    <div class="panel mt-6">
      <app-empty-state icon="bi-signpost-split" title="This page doesn't exist" message="The link may be out of date, or the item was deleted.">
        <a routerLink="/dashboard" class="btn btn-primary btn-sm">Go to the dashboard</a>
        <a routerLink="/agents" class="btn btn-quiet btn-sm">View agents</a>
      </app-empty-state>
    </div>
  `,
})
export class NotFound {}
