import { IntegrationError, type OutboundResponse } from '../outbound-http';
import { GoogleAccessError, record } from '../provider-kit';

/** Turns an error from a Google API into something the owner can act on. */
export function expectGoogle(app: string, response: OutboundResponse, missing = `This was not found in ${app}.`): OutboundResponse {
  if (response.ok) return response;
  const reason = JSON.stringify(record(response.json)['error'] ?? '');
  if (/SERVICE_DISABLED|accessNotConfigured/.test(reason)) {
    throw new IntegrationError(`Turn on the ${app} API in your Google Cloud project, wait a few minutes and try again.`);
  }
  if (response.status === 429 || /rateLimitExceeded|RESOURCE_EXHAUSTED|quotaExceeded/i.test(reason)) {
    throw new IntegrationError(`${app} received too many requests. Try again later.`);
  }
  if (/SCOPE_INSUFFICIENT|insufficientPermissions/i.test(reason)) throw new GoogleAccessError(`Reconnect Google and allow access to ${app}.`);
  if (response.status === 403) throw new IntegrationError(`Your Google account is not allowed to do this in ${app}.`);
  if (response.status === 404) throw new IntegrationError(missing);
  throw new IntegrationError(`${app} answered with an error (HTTP ${response.status}).`);
}
