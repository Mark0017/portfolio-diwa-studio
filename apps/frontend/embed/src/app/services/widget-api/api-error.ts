import type { ApiErrorBody, ChatErrorKind } from '../../shared/models/interface/chat.interface';

const SESSION_CODES = ['SESSION_EXPIRED', 'SESSION_REQUIRED'];
const UNAVAILABLE_CODES = ['AGENT_UNAVAILABLE', 'DOMAIN_NOT_ALLOWED', 'ORIGIN_MISMATCH'];

/** An API failure mapped to what the widget should do about it. */
export class ApiError extends Error {
  constructor(
    readonly kind: ChatErrorKind,
    message: string,
    readonly status = 0,
    readonly code?: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }

  static network(): ApiError {
    return new ApiError('network', 'Could not reach the assistant.', 0, 'NETWORK');
  }

  static fromBody(status: number, body: unknown): ApiError {
    const b = (body && typeof body === 'object' ? body : {}) as ApiErrorBody;
    const code = typeof b.code === 'string' ? b.code : undefined;
    const raw = Array.isArray(b.message) ? b.message.join(' ') : typeof b.message === 'string' ? b.message : '';
    const message = raw || (status ? `Request failed (HTTP ${status}).` : 'Request failed.');

    let kind: ChatErrorKind = 'server';
    if (code && SESSION_CODES.includes(code)) kind = 'session';
    else if (code && UNAVAILABLE_CODES.includes(code)) kind = 'unavailable';
    else if (code === 'CONVERSATION_LIMIT') kind = 'conversation-limit';
    else if (code === 'MESSAGE_TOO_LONG') kind = 'too-long';
    else if (code === 'NETWORK') kind = 'network';
    else if (status === 429) kind = 'rate-limit';
    else if (status === 401) kind = 'session';
    return new ApiError(kind, message, status, code);
  }
}
