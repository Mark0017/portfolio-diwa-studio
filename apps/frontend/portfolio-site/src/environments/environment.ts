/**
 * Development configuration. Everything here ships to the browser: never put secrets here.
 */
export const environment = {
  production: false,
  /** NestJS API base URL (includes the `/api` prefix). */
  apiUrl: 'http://localhost:3000/api',
  /** Chat widget loader served by the `embed` app. Loaded only when a visitor clicks "Chat". */
  embedLoaderUrl: 'http://localhost:4400/embed-loader.js',
  /** Voice orb loader served by the `embed-orb` app. Loaded only when a visitor clicks "Talk". */
  orbLoaderUrl: 'http://localhost:4500/orb-loader.js',
};
