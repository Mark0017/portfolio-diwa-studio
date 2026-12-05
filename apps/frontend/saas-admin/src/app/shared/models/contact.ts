import type { Paged } from './common';

export interface ContactMessage {
  id: string;
  name: string;
  email: string;
  subject: string | null;
  message: string;
  origin: string | null;
  readAt: string | null;
  createdAt: string;
}

export interface ContactPage extends Paged<ContactMessage> {
  unread: number;
}
