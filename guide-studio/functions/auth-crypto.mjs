const encoder = new TextEncoder();
const PBKDF2_ITERATIONS = 210_000;

function base64Url(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

function fromBase64Url(value) {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '='));
  return Uint8Array.from(binary, character => character.charCodeAt(0));
}

function constantTimeEqual(a, b) {
  if (a.length !== b.length) return false;
  let difference = 0;
  for (let index = 0; index < a.length; index += 1) difference |= a[index] ^ b[index];
  return difference === 0;
}

async function derive(password, salt) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({
    name: 'PBKDF2',
    hash: 'SHA-256',
    salt,
    iterations: PBKDF2_ITERATIONS,
  }, key, 256);
  return new Uint8Array(bits);
}

export async function hashPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await derive(password, salt);
  return { salt: base64Url(salt), hash: base64Url(hash) };
}

export async function verifyPassword(password, salt, expectedHash) {
  try {
    const actual = await derive(password, fromBase64Url(salt));
    return constantTimeEqual(actual, fromBase64Url(expectedHash));
  } catch {
    return false;
  }
}

export async function sha256(value) {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(value));
  return base64Url(new Uint8Array(digest));
}

export async function secretMatches(provided, expected) {
  if (!expected) return false;
  const [actual, wanted] = await Promise.all([sha256(provided), sha256(expected)]);
  return constantTimeEqual(encoder.encode(actual), encoder.encode(wanted));
}

export function newSessionToken() {
  return base64Url(crypto.getRandomValues(new Uint8Array(32)));
}
