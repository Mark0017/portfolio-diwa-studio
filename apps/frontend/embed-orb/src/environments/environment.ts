/** Development configuration (replaced by environment.prod.ts in production builds). */
export const environment = {
  production: false,
  /** Base URL of the DIWA API, ending in /api. The voice socket is derived from it. */
  apiUrl: 'http://localhost:3000/api',
  /** Origins of the saas-admin app allowed to drive the voice playground. */
  adminOrigins: ['http://localhost:4300'],
};
