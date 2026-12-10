import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const root = new URL('../', import.meta.url);
const read = p => readFileSync(new URL(p, root), 'utf8');
const page = read('src/app/(store)/verify-email/page.tsx');
const account = read('src/app/(store)/account/verify-email/page.tsx');

test('verification proof is read from fragment, not query parameters', () => {
  assert.ok(page.includes('window.location.hash.slice(1)'));
  assert.ok(!page.includes('location.search'));
  assert.ok(page.includes('window.history.replaceState'));
});
test('proof is consumed only by an API POST; no bare confirm() call', () => {
  assert.ok(page.includes('api("/auth/email/confirm", { body: { token: proof } })'));
  assert.ok(page.includes('onClick={() => token && confirm(token)}'));
  assert.ok(!page.includes('confirm();'));
});
test('proof is not persisted in browser storage', () => {
  assert.ok(!page.includes('localStorage'));
  assert.ok(!page.includes('sessionStorage'));
  assert.ok(page.includes('setPhase("verified")'));
  assert.ok(page.includes('setToken("")'));
});
test('verification document forbids indexing and referrers', () => {
  const layout = read('src/app/(store)/verify-email/layout.tsx');
  assert.ok(layout.includes('index: false'));
  assert.ok(layout.includes('referrer: "no-referrer"'));
});
test('resend page exposes truthful queue status and blocks unconfigured delivery', () => {
  assert.ok(account.includes('!data.sending_enabled'));
  assert.ok(account.includes('data?.status !== "queued"'));
  assert.ok(account.includes('role={error ? "alert" : "status"}'));
  assert.ok(account.includes('retry_after'));
});
test('StrictMode cannot erase the proof on its second effect run', () => {
  assert.ok(page.includes('if (started.current) return;'));
});

test('email OTP uses authenticated confirmation and truthful uncertain status', () => {
  assert.ok(account.includes('"/auth/email/confirm-code"'));
  assert.ok(account.includes('code.length !== 6'));
  assert.ok(account.includes('uncertain:'));
  assert.ok(!account.includes('Altare'));
  // the OTP input itself lives in the shared verification component
  const input = read('src/components/verify-email.tsx');
  assert.ok(input.includes('autoComplete="one-time-code"'));
});
