/**
 * Development configuration. Everything here ships to the browser: never put secrets here.
 * `supabaseAnonKey` is the Supabase publishable (anon) key, which is public by design.
 */
export const environment = {
  production: false,
  apiUrl: 'http://localhost:3000/api',
  supabaseUrl: "https://ilxlottykexfgvgjgocd.supabase.co",
  supabaseAnonKey: "sb_publishable_hBx7H_1elKpCmsNWP7SrRw_uE4Z_6Ca",
  embedAppUrl: 'http://localhost:4400',
  orbAppUrl: 'http://localhost:4500',
};
