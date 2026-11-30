/* global __APP_VERSION__ */
export const CONFIG = {
  apiBase: (import.meta.env.VITE_API_BASE || 'https://vertexqualityhub.com').replace(/\/$/, ''),
  tagHost: import.meta.env.VITE_TAG_HOST || 'vertexqualityhub.com',
  userPoolId: import.meta.env.VITE_COGNITO_USER_POOL_ID || '',
  clientId: import.meta.env.VITE_COGNITO_CLIENT_ID || '',
  demo: import.meta.env.VITE_DEMO === '1', // self-contained demo: sample RMG meters, nothing leaves the phone
  appVersion: typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : 'dev',
};

export const tagUrl = (code) => `https://${CONFIG.tagHost}/m/${code}`;
