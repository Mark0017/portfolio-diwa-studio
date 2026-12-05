import { ChangeDetectionStrategy, Component, ElementRef, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { PortfolioApi } from '../../../../services/portfolio-api';
import { CONTACT, PROFILE, SOCIAL_LINKS } from '../../../../shared/data/profile.data';
import { Reveal } from '../../../../shared/directives/reveal';
import { SocialLinks } from '../../../../shared/social-links/social-links';

type SendStatus = 'idle' | 'sending' | 'sent' | 'error';
type Field = 'name' | 'email' | 'subject' | 'message';

/** Contact details plus the form posting to `POST /public/contact`. */
@Component({
  selector: 'app-contact-section',
  imports: [ReactiveFormsModule, Reveal, SocialLinks],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './contact-section.html',
  styleUrl: './contact-section.scss',
})
export class ContactSection {
  private readonly api = inject(PortfolioApi);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  protected readonly profile = PROFILE;
  protected readonly copy = CONTACT;
  protected readonly github = SOCIAL_LINKS.find((s) => s.id === 'github');
  protected readonly limits = { name: 120, email: 320, subject: 200, message: 5000, messageMin: 5 };

  protected readonly form = inject(FormBuilder).nonNullable.group({
    name: ['', [Validators.required, Validators.maxLength(this.limits.name)]],
    email: ['', [Validators.required, Validators.email, Validators.maxLength(this.limits.email)]],
    subject: ['', [Validators.maxLength(this.limits.subject)]],
    message: [
      '',
      [Validators.required, Validators.minLength(this.limits.messageMin), Validators.maxLength(this.limits.message)],
    ],
    /** Honeypot: hidden from people, filled in by bots. */
    website: [''],
  });

  protected readonly status = signal<SendStatus>('idle');
  protected readonly errorMessage = signal('');
  protected readonly submitted = signal(false);
  protected readonly sentTo = signal('');

  protected showError(field: Field): boolean {
    const control = this.form.controls[field];
    return control.invalid && (control.touched || this.submitted());
  }

  protected errorFor(field: Field): string {
    const errors = this.form.controls[field].errors ?? {};
    if (errors['required']) {
      return field === 'name' ? 'Enter your name.' : field === 'email' ? 'Enter your email address.' : 'Write a message.';
    }
    if (errors['email']) return 'Enter a valid email address, like name@example.com.';
    if (errors['minlength']) return `Write at least ${this.limits.messageMin} characters.`;
    if (errors['maxlength']) return `Keep this under ${(errors['maxlength'] as { requiredLength: number }).requiredLength} characters.`;
    return 'Check this field.';
  }

  protected async submit(): Promise<void> {
    if (this.status() === 'sending') return;
    this.submitted.set(true);
    this.form.markAllAsTouched();
    if (this.form.invalid) {
      this.focusFirstInvalid();
      return;
    }

    const { name, email, subject, message, website } = this.form.getRawValue();
    this.status.set('sending');
    this.errorMessage.set('');
    try {
      await this.api.sendContact({
        name: name.trim(),
        email: email.trim(),
        ...(subject.trim() ? { subject: subject.trim() } : {}),
        message: message.trim(),
        website,
      });
      this.sentTo.set(email.trim());
      this.status.set('sent');
      this.submitted.set(false);
      this.form.reset();
    } catch (error) {
      const err = error as { status?: number; message?: string };
      this.errorMessage.set(this.describe(err.status ?? 0, err.message ?? ''));
      this.status.set('error');
    }
  }

  protected sendAnother(): void {
    this.status.set('idle');
    queueMicrotask(() => this.host.nativeElement.querySelector<HTMLInputElement>('#contact-name')?.focus());
  }

  private describe(status: number, message: string): string {
    if (status === 429) {
      return `Too many messages: you've sent several in a short time. Please wait about 10 minutes, or email me at ${this.profile.email}.`;
    }
    if (status === 0) return `Couldn't reach the server. Check your connection, or email me at ${this.profile.email}.`;
    if (status >= 400 && status < 500 && message) return message;
    return `The message couldn't be sent. Please try again, or email me at ${this.profile.email}.`;
  }

  private focusFirstInvalid(): void {
    const order: Field[] = ['name', 'email', 'subject', 'message'];
    const first = order.find((f) => this.form.controls[f].invalid);
    if (first) this.host.nativeElement.querySelector<HTMLElement>(`#contact-${first}`)?.focus();
  }
}
