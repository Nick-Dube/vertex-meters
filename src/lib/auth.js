// Cognito sign-in against the Quality Hub user pool (SRP - the password never leaves the phone).
// Tokens live in the WebView's localStorage; the refresh token keeps engineers signed in for the
// pool's refresh-token lifetime. Readings taken offline never need a live token - they wait in the
// queue until the phone is back online and the session can be refreshed.
import { CognitoUserPool, CognitoUser, AuthenticationDetails } from 'amazon-cognito-identity-js';
import { CONFIG } from './config.js';

let pool;
function getPool() {
  if (!CONFIG.userPoolId || !CONFIG.clientId) throw new Error('App not configured: set VITE_COGNITO_USER_POOL_ID and VITE_COGNITO_CLIENT_ID.');
  pool ||= new CognitoUserPool({ UserPoolId: CONFIG.userPoolId, ClientId: CONFIG.clientId });
  return pool;
}

export class AuthExpiredError extends Error {}

/** Is someone signed in on this phone (even if the access token has expired)? */
export function storedUsername() {
  if (CONFIG.demo) return localStorage.getItem('demo-user');
  try { return getPool().getCurrentUser()?.getUsername() || null; } catch { return null; }
}

/** A valid ID token, refreshing silently when needed. Throws AuthExpiredError if a new sign-in is required. */
export function getIdToken() {
  if (CONFIG.demo) return Promise.resolve('demo');
  return new Promise((resolve, reject) => {
    let user;
    try { user = getPool().getCurrentUser(); } catch (e) { return reject(e); }
    if (!user) return reject(new AuthExpiredError('Not signed in'));
    user.getSession((err, session) => {
      if (err) {
        const code = err.code || err.name;
        if (code === 'NotAuthorizedException' || /refresh token/i.test(err.message || '')) return reject(new AuthExpiredError('Session expired'));
        return reject(err); // usually a network error - caller treats as offline
      }
      if (!session?.isValid()) return reject(new AuthExpiredError('Session expired'));
      resolve(session.getIdToken().getJwtToken());
    });
  });
}

export function idTokenClaims() {
  return new Promise((resolve) => {
    const user = getPool().getCurrentUser();
    if (!user) return resolve(null);
    user.getSession((err, session) => resolve(err || !session ? null : session.getIdToken().decodePayload()));
  });
}

/**
 * Sign in. Resolves with one of:
 *   { status: 'ok' }
 *   { status: 'newPassword', submit(newPassword) }
 *   { status: 'mfa', kind: 'totp'|'sms', destination?, submit(code) }
 * Each submit() returns another result of the same shape.
 */
export function signIn(email, password) {
  if (CONFIG.demo) { localStorage.setItem('demo-user', email || 'demo'); return Promise.resolve({ status: 'ok' }); }
  const user = new CognitoUser({ Username: email.trim().toLowerCase(), Pool: getPool() });
  const details = new AuthenticationDetails({ Username: email.trim().toLowerCase(), Password: password });
  return new Promise((resolve, reject) => {
    const callbacks = {
      onSuccess: () => resolve({ status: 'ok' }),
      onFailure: (err) => reject(friendly(err)),
      newPasswordRequired: () => resolve({
        status: 'newPassword',
        submit: (pw) => new Promise((res, rej) => user.completeNewPasswordChallenge(pw, {}, wrap(res, rej))),
      }),
      totpRequired: () => resolve({
        status: 'mfa', kind: 'totp',
        submit: (code) => new Promise((res, rej) => user.sendMFACode(code, wrap(res, rej), 'SOFTWARE_TOKEN_MFA')),
      }),
      mfaRequired: (_name, params) => resolve({
        status: 'mfa', kind: 'sms', destination: params?.CODE_DELIVERY_DESTINATION,
        submit: (code) => new Promise((res, rej) => user.sendMFACode(code, wrap(res, rej))),
      }),
      selectMFAType: () => user.sendMFASelectionAnswer('SOFTWARE_TOKEN_MFA', callbacks),
    };
    const wrap = (res, rej) => ({ ...callbacks, onSuccess: () => res({ status: 'ok' }), onFailure: (e) => rej(friendly(e)) });
    user.authenticateUser(details, callbacks);
  });
}

export function signOut() {
  if (CONFIG.demo) localStorage.removeItem('demo-user');
  try { getPool().getCurrentUser()?.signOut(); } catch { /* ignore */ }
}

function friendly(err) {
  const code = err?.code || err?.name;
  const map = {
    NotAuthorizedException: 'Incorrect email or password.',
    UserNotFoundException: 'Incorrect email or password.',
    CodeMismatchException: 'That code is not right - try again.',
    ExpiredCodeException: 'That code has expired - sign in again.',
    PasswordResetRequiredException: 'Your password needs resetting - use Quality Hub on the web first.',
    InvalidPasswordException: err?.message || 'Password does not meet the rules.',
    LimitExceededException: 'Too many attempts - wait a few minutes.',
    NetworkError: 'No connection - you need signal to sign in the first time.',
  };
  return new Error(map[code] || err?.message || 'Sign-in failed.');
}
