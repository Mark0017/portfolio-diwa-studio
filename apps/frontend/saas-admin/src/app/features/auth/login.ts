import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { AuthService } from '../../core/auth/auth.service';
import { BrandMark } from '../../shared/ui/brand-mark';

const NOTICES = {
  expired: {
    tone: 'warn',
    text: 'Your session expired or could not be verified by the API. Sign in again to continue.',
  },
  forbidden: {
    tone: 'danger',
    text: 'This account is not authorized to manage this platform.',
  },
  'signed-out': { tone: 'info', text: 'You have been signed out.' },
} as const;

@Component({
  selector: 'app-login',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, BrandMark],
  templateUrl: './login.html',
  styleUrl: './login.scss',
})
export class Login {
  protected readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly fb = inject(NonNullableFormBuilder);

  readonly returnUrl = input<string | undefined>();

  protected readonly form = this.fb.group({
    email: ['', [Validators.required, Validators.email]],
    password: ['', [Validators.required]],
  });
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly showPassword = signal(false);
  protected readonly notice = computed(() => {
    const key = this.auth.notice();
    return key ? NOTICES[key] : null;
  });

  protected readonly channels = [
    { label: 'Portfolio', icon: 'bi-window-sidebar', note: 'Featured on your site' },
    { label: 'Chat widget', icon: 'bi-chat-dots', note: 'Embedded on any domain you allow' },
    { label: 'Voice orb', icon: 'bi-soundwave', note: 'Real-time voice conversations' },
  ];

  async submit(): Promise<void> {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.busy.set(true);
    this.error.set(null);
    const { email, password } = this.form.getRawValue();
    const failure = await this.auth.signIn(email.trim(), password);
    if (failure) {
      this.error.set(failure);
      this.busy.set(false);
      return;
    }
    const check = await this.auth.verifyOwner();
    this.busy.set(false);
    if (check === 'ok' || check === 'unreachable') {
      const target = this.returnUrl();
      const safe = target && target.startsWith('/') && !target.startsWith('//') ? target : '/dashboard';
      await this.router.navigateByUrl(safe);
    }
    // 401/403: the HTTP layer signs out and the notice explains why.
  }

  protected invalid(name: 'email' | 'password'): boolean {
    const control = this.form.controls[name];
    return control.invalid && control.touched;
  }
}
