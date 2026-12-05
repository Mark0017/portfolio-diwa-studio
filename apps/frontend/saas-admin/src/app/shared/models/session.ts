/** GET /admin/me */
export interface OwnerProfile {
  userId: string;
  email: string | null;
  displayName: string | null;
  isOwner: true;
  lastLoginAt: string | null;
}

/** GET /health (public) */
export interface HealthReport {
  status: 'ok' | 'degraded';
  database: 'up' | 'down' | 'not-configured';
  gemini: 'configured' | 'not-configured';
  storage: 'configured' | 'not-configured';
  auth: 'configured' | 'not-configured';
  time: string;
}
