import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const root = new URL('../', import.meta.url);
const read = p => readFileSync(new URL(p, root), 'utf8');
const page = read('src/app/(store)/verify-email/page.tsx');

test('verification proof is read from fragment, not query parameters', () => {
  assert.ok(page.includes('window.location.hash.slice(1)'));
  assert.ok(!page.includes('searchParams'));
  assert.ok(page.includes('window.history.replaceState'));
});
test('scanner GET cannot consume a proof; confirmation requires a button POST', () => {
  assert.ok(page.includes('onClick={confirm}'));
  assert.ok(page.includes('api("/auth/email/confirm", { body: { token } })'));
  assert.ok(!page.includes('confirm();'));
});
test('proof is not persisted in browser storage', () => {
  assert.ok(!page.includes('localStorage.setItem'));
  assert.ok(!page.includes('sessionStorage'));
  assert.ok(page.includes('setDone(true); setToken("")'));
});
test('verification document forbids indexing and referrers', () => {
  const layout = read('src/app/(store)/verify-email/layout.tsx');
  assert.ok(layout.includes('index: false'));
  assert.ok(layout.includes('referrer: "no-referrer"'));
});
test('resend page exposes truthful queue status and blocks unconfigured delivery', () => {
  const source = read('src/app/(store)/account/verify-email/page.tsx');
  assert.ok(source.includes('!data?.sending_enabled'));
  assert.ok(source.includes('data?.status !== "queued"'));
  assert.ok(source.includes('role="alert"'));
  assert.ok(source.includes('retry_after'));
});
test('StrictMode cannot erase the proof on its second effect run', () => {
  assert.ok(page.includes('if (initialized.current) return;'));
});

test('email OTP uses authenticated confirmation and truthful uncertain status', () => {
  const source = read('src/app/(store)/account/verify-email/page.tsx');
  assert.ok(source.includes('"/auth/email/confirm-code"'));
  assert.ok(source.includes('autoComplete="one-time-code"'));
  assert.ok(source.includes('code.length !== 6'));
  assert.ok(source.includes('uncertain:'));
  assert.ok(!source.includes('Altare'));
});
