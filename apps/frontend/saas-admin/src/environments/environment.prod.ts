/**
 * Production configuration (replaces environment.ts in production builds).
 * Fill in your deployed URLs. Everything here ships to the browser: never put secrets here.
 * `supabaseAnonKey` is the Supabase publishable (anon) key, which is public by design.
 */
export const environment = {
  production: true,
  apiUrl: 'https://api.example.com/api',
  supabaseUrl: '',
  supabaseAnonKey: '',
  embedAppUrl: 'https://embed.example.com',
  orbAppUrl: 'https://orb.example.com',
};
