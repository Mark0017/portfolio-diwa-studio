import { inject } from '@angular/core';
import { Router, type CanActivateFn, type CanDeactivateFn } from '@angular/router';
import { ConfirmService } from '../ui/confirm.service';
import { AuthService } from './auth.service';

/** UX-only gate: the backend enforces owner access on every request. */
export const ownerGuard: CanActivateFn = async (_route, state) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  if (!auth.configured) return router.createUrlTree(['/login']);

  const result = await auth.verifyOwner();
  // When the API is unreachable, let the owner in: pages show their own errors with retry.
  if (result === 'ok' || result === 'unreachable') return true;
  if (result === 'unauthenticated' && !auth.notice()) {
    return router.createUrlTree(['/login'], { queryParams: { returnUrl: state.url } });
  }
  return router.createUrlTree(['/login']);
};

/** Keeps a signed-in owner away from the login page. */
export const guestGuard: CanActivateFn = async () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  if (!auth.configured) return true;
  await auth.whenReady();
  return auth.session() && !auth.notice() ? router.createUrlTree(['/dashboard']) : true;
};

/** Implemented by pages with forms that can hold unsaved edits. */
export interface HasUnsavedChanges {
  hasUnsavedChanges(): boolean;
}

export const unsavedChangesGuard: CanDeactivateFn<HasUnsavedChanges> = (component) => {
  if (!component?.hasUnsavedChanges?.()) return true;
  return inject(ConfirmService).confirm({
    title: 'Leave without saving?',
    message: 'You have unsaved changes on this page. If you leave now they will be lost.',
    confirmLabel: 'Discard changes',
    cancelLabel: 'Keep editing',
    tone: 'danger',
  });
};
