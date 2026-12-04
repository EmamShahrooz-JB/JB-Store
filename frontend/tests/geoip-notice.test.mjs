import test, { after } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const tmp = mkdtempSync(join(tmpdir(), "jb-geoip-test-"));
const compiled = ts.transpileModule(readFileSync(new URL("../src/lib/geoip-notice.ts", import.meta.url), "utf8"), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
}).outputText;
writeFileSync(join(tmp, "geoip.cjs"), compiled);
const { countryStatus, createCountryLookup, createNoticeGate, GEOIP_URL, GEOIP_CACHE_KEY, GEOIP_NOTICE_KEY, VPN_NOTICE_TEXT } = require(join(tmp, "geoip.cjs"));
after(() => rmSync(tmp, { recursive: true, force: true }));
const memory = () => {
  const values = new Map();
  return { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
};
const reply = (body, ok = true) => async () => ({ ok, json: async () => body });

for (const [value, expected] of [["IR", "iran"], [" ir ", "iran"], ["DE", "foreign"], ["US", "foreign"], ["AE", "foreign"], ["GB", "foreign"], [null, "unknown"], [undefined, "unknown"], [42, "unknown"], ["", "unknown"], ["XX", "unknown"], ["ZZ", "unknown"], ["T1", "unknown"], ["EU", "unknown"], ["Iran", "unknown"]]) {
  test(`country validation: ${String(value)} → ${expected}`, () => assert.equal(countryStatus(value), expected));
}
test("exact requested Persian copy", () => assert.equal(VPN_NOTICE_TEXT, "کاربر گرامی، برای استفاده بهتر و تجربه مطلوب‌تر از امکانات سایت، می‌توانید VPN خود را خاموش کنید."));
test("Iran lookup never returns foreign", async () => assert.equal(await createCountryLookup(reply({ country: "IR" }), memory())(), "iran"));
test("foreign lookup, privacy options and no retained IP", async () => {
  const storage = memory();
  const lookup = createCountryLookup(async (url, options) => {
    assert.equal(url, GEOIP_URL);
    assert.equal(options.credentials, "omit");
    assert.equal(options.referrerPolicy, "no-referrer");
    assert.equal(options.redirect, "error");
    assert.equal(options.cache, "no-store");
    assert.ok(options.signal instanceof AbortSignal);
    assert.equal(options.body, undefined);
    return { ok: true, json: async () => ({ ip: "203.0.113.1", country: "DE" }) };
  }, storage);
  assert.equal(await lookup(), "foreign");
  assert.equal(storage.getItem(GEOIP_CACHE_KEY), "foreign");
});
test("concurrent calls share a single request", async () => {
  let calls = 0;
  const lookup = createCountryLookup(async () => { calls++; await new Promise((r) => setTimeout(r, 10)); return { ok: true, json: async () => ({ country: "DE" }) }; }, memory());
  assert.deepEqual(await Promise.all([lookup(), lookup(), lookup()]), ["foreign", "foreign", "foreign"]);
  assert.equal(calls, 1);
});
test("session cache survives a newly-created lookup", async () => {
  const storage = memory();
  await createCountryLookup(reply({ country: "IR" }), storage)();
  const lookup = createCountryLookup(() => { throw new Error("must not call network"); }, storage);
  assert.equal(await lookup(), "iran");
});
for (const body of [null, [], {}, { country: null }, { country: "XX" }, { country: 1 }]) {
  test(`unknown/malformed JSON fails silently: ${JSON.stringify(body)}`, async () => assert.equal(await createCountryLookup(reply(body), memory())(), "unknown"));
}
test("HTTP errors do not show a foreign result", async () => assert.equal(await createCountryLookup(reply({ country: "DE" }, false), memory())(), "unknown"));
test("network failure is cached; navigation does not retry", async () => {
  const storage = memory(); let calls = 0;
  const fail = async () => { calls++; throw new Error("offline"); };
  const lookup = createCountryLookup(fail, storage);
  assert.equal(await lookup(), "unknown");
  assert.equal(await lookup(), "unknown");
  assert.equal(await createCountryLookup(fail, storage)(), "unknown");
  assert.equal(calls, 1);
});
test("invalid JSON is harmless", async () => assert.equal(await createCountryLookup(async () => ({ ok: true, json: async () => { throw new Error("invalid JSON"); } }), memory())(), "unknown"));
test("timeout is bounded even if a fetcher ignores abort", async () => {
  let signal;
  const lookup = createCountryLookup(async (_url, opts) => { signal = opts.signal; return new Promise(() => {}); }, memory(), 10);
  assert.equal(await lookup(), "unknown");
  assert.equal(signal.aborted, true);
});
test("session and memory gate prevent duplicate display", () => {
  const storage = memory(); const claim = createNoticeGate(storage);
  assert.equal(claim(), true);
  assert.equal(claim(), false);
  assert.equal(createNoticeGate(storage)(), false);
  assert.equal(storage.getItem(GEOIP_NOTICE_KEY), "1");
});
test("storage disabled: lookup and once-per-mount guard still work", async () => {
  const blocked = { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); } };
  assert.equal(await createCountryLookup(reply({ country: "DE" }), blocked)(), "foreign");
  const claim = createNoticeGate(blocked);
  assert.equal(claim(), true); assert.equal(claim(), false);
});
test("no storage API is also supported", async () => {
  assert.equal(await createCountryLookup(reply({ country: "DE" }), null)(), "foreign");
  const claim = createNoticeGate(null);
  assert.equal(claim(), true); assert.equal(claim(), false);
});
test("SSR does not perform a GeoIP request or claim a notice", async () => {
  const { getVisitorCountry, claimVpnNotice } = require(join(tmp, "geoip.cjs"));
  assert.equal(await getVisitorCountry(), "unknown");
  assert.equal(claimVpnNotice(), false);
});
