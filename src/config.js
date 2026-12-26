// Change the app's display name here (and "name" in app.json for the home-screen label).
// Display name: Arabic سهرة, English Sahra (bundle id / package stay com.za7ef.mapp so it updates in place).
export const APP_NAME_AR = 'سهرة';
export const APP_NAME_EN = 'Sahra';
export const APP_NAME = APP_NAME_AR;
export const appName = (lang) => (lang === 'en' ? APP_NAME_EN : APP_NAME_AR);
export const APP_VERSION = '1.4.36';
export const DEVELOPER = 'za7ef';
export const DEVELOPER_URL = 'https://github.com/za7ef';
export const REPO_URL = 'https://github.com/za7ef/m-app';

// TMDB v3 api key (client use is allowed; TMDB is credited in About). Non-commercial use.
export const TMDB_KEY = '1f2ce10587d98537706117904d0125b1';
