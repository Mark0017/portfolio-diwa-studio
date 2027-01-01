import { Injectable, inject } from '@angular/core';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { apiErrorMessage } from '../../../core/http/api-error';
import { ConfirmService } from '../../../core/ui/confirm.service';
import { ToastService } from '../../../core/ui/toast.service';
import { AgentsApi } from '../../../shared/api/agents-api';
import type { AgentDetail, AgentStatus } from '../../../shared/models';

/** Agent row/detail actions shared by the list and the detail page (with confirmations and toasts). */
@Injectable({ providedIn: 'root' })
export class AgentActions {
  private readonly api = inject(AgentsApi);
  private readonly confirm = inject(ConfirmService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);

  async setStatus(agent: { id: string; name: string }, status: AgentStatus): Promise<AgentDetail | null> {
    try {
      const updated = await firstValueFrom(this.api.setStatus(agent.id, status));
      this.toast.success(
        status === 'ACTIVE' ? `${agent.name} is active` : `${agent.name} is inactive`,
        status === 'ACTIVE'
          ? 'It answers on every channel that is switched on in Deployment.'
          : 'It no longer answers visitors. You can still test it in the Try it panel.',
      );
      return updated;
    } catch (err) {
      this.toast.error('Could not change the status', apiErrorMessage(err));
      return null;
    }
  }

  async duplicate(agent: { id: string; name: string }, open = true): Promise<AgentDetail | null> {
    try {
      const copy = await firstValueFrom(this.api.duplicate(agent.id));
      this.toast.success('Agent duplicated', `"${copy.name}" was created as an inactive, private copy with the same knowledge and integrations.`);
      if (open) await this.router.navigate(['/agents', copy.id]);
      return copy;
    } catch (err) {
      this.toast.error('Could not duplicate the agent', apiErrorMessage(err));
      return null;
    }
  }

  async remove(agent: { id: string; name: string }): Promise<boolean> {
    const confirmed = await this.confirm.confirm({
      title: `Delete ${agent.name}?`,
      message:
        'This permanently deletes the agent with its configuration, knowledge sources and files, integrations, conversations and usage history. Live embeds stop working immediately.',
      confirmLabel: 'Delete agent',
      tone: 'danger',
      requireText: agent.name,
    });
    if (!confirmed) return false;
    try {
      await firstValueFrom(this.api.remove(agent.id));
      this.toast.success('Agent deleted', `"${agent.name}" and its data were removed.`);
      return true;
    } catch (err) {
      this.toast.error('Could not delete the agent', apiErrorMessage(err));
      return false;
    }
  }
}
