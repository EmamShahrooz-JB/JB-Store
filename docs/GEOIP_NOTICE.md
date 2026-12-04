# Country-aware connection suggestion

## Behaviour

Root layout mounts `VpnNotice` once, outside page transitions. Only a recognised, non-IR ISO 3166-1 country code makes a visitor eligible. The exact displayed text is:

> کاربر گرامی، برای استفاده بهتر و تجربه مطلوب‌تر از امکانات سایت، می‌توانید VPN خود را خاموش کنید.

This is an advisory based on the country of the connection. It does **not** detect a VPN, identify nationality, block access, affect payments, or alter authentication.

- After document load, wait 1400 ms and schedule during idle time (idle timeout 2000 ms).
- Request only in a visible tab. If hidden while lookup completes, display is deferred until visible.
- One shared request, 3000 ms timeout including response parsing, no automatic retries.
- A recognised foreign country: one toast per tab session, 8000 ms readable time plus 260 ms exit.
- Hover, keyboard focus and background-tab time pause the dismissal clock. Manual close is available.
- `role=status` / `aria-live=polite`; focus is not moved, no modal backdrop, page remains interactive.
- RTL, responsive, theme-variable colours, reduced-motion styles. Top-left positioning avoids existing bottom cookie/toast UI.
- Iran, malformed/unknown/pseudo-country codes, HTTP errors, rate limiting, blocked CORS, offline and timeout: no toast; store works normally.

## Source and IP correctness

Service: **Country.is**, `https://api.country.is/`.
Official documentation: https://country.is/

Its published documentation describes country lookup using MaxMind GeoLite2 and Cloudflare data, daily refresh, free commercial use without an API key, and a 10 requests/second/IP infrastructure abuse limit. Provider policy and availability can change; this is never a dependency for using the store.

The lookup happens **in the visitor's browser**, not the Next/FastAPI server. Therefore Country.is sees the actual outbound connection (including a VPN exit if used), instead of the Altare/container/proxy address. No trust in visitor-supplied forwarding/country headers is needed.

CSP `connect-src` narrowly permits `https://api.country.is`; the other directives are unchanged. No third-party JavaScript, SDK or npm package is loaded. There is no server-side GeoIP request during SSR/build, no database write, and no change to backend IP/rate-limit handling.

## Privacy and persistence

The service necessarily receives the connection IP, as any request destination does. The request uses:

- `credentials: omit` (no store cookies or auth),
- `referrerPolicy: no-referrer` (no store page URL),
- `redirect: error` (do not follow provider redirects),
- no request body, device location/GPS, account ID or custom tracking header.

The application discards the response IP and retains only:

- `sessionStorage.jb_geoip_country_v1`: `iran`, `foreign`, or `unknown`;
- `sessionStorage.jb_geoip_notice_v1`: `1` once display is claimed.

Failures are cached for the session too, preventing navigation from repeatedly trying a broken service. Module-level single-flight and once guards work even when storage access throws. When storage is completely disabled, guards survive client navigation but cannot persist through a full reload; this limitation is intentional rather than using a tracking identifier/cookie.

A new normal tab session triggers a new lookup. Country changes during an already-checked session are not polled; reopen a tab/session to check again. sessionStorage may be copied by the browser when a tab is duplicated, which can suppress a redundant notice.

Privacy and cookies pages include an additive disclosure in the frontend without replacing admin-managed page content.

## Files

- `frontend/src/lib/geoip-notice.ts`: ISO validation, bounded lookup, session cache and display gate.
- `frontend/src/components/VpnNotice.tsx`: deferred lifecycle, live region, dismissal and pause handling.
- `frontend/src/components/VpnNotice.module.css`: visual design and motion.
- `frontend/src/app/layout.tsx`: singleton root mount.
- `frontend/next.config.ts`: narrow provider connect-src allowlist.
- `frontend/tests/geoip-notice.test.mjs`: Node built-in tests; compiles the isolated utility using the existing TypeScript dependency. No additional npm dependency.

## Checks

```bash
cd frontend
npm run test:geoip
npm run lint
```

Automated coverage: Iran vs foreign, unknown/malformed codes, exact copy, privacy fetch options, single-flight, session reuse, invalid JSON, HTTP/network failure, bounded timeout even for an uncooperative fetcher, blocked storage, once-only claim, and SSR.

Browser checks performed on an isolated harness bundling the actual production component with CSP enforced:

- real Country.is request succeeds from the browser and shows the notice for its non-IR egress;
- simulated IR produces no toast;
- simulated foreign country produces one toast and auto-dismisses;
- a reload without clearing storage produces zero additional lookup requests and no duplicate toast;
- navigation in the harness does not repeat it;
- network error produces no toast and leaves the page usable;
- mobile 390px layout, hover pause and manual close inspected.

The harness alone contains scenario simulation; no URL switch, fake country override or debug control ships in the store.

Before reporting a release as live, verify the production build/deploy and browser behaviour on the real domain. For an end-to-end Iran test use an actual Iranian network; simulated country fixtures test branching, not the geolocation provider's accuracy. No IP geolocation service can promise perfect country accuracy.

## Manual production acceptance

1. Fresh session with Iranian egress: wait after load; no VPN suggestion.
2. Fresh session with known foreign egress: notice appears, exact text, dismisses after ~8 visible/unpaused seconds.
3. Navigate/reload in same session: no second toast and no additional Country.is lookup.
4. Block the provider using browser tooling: no toast/error overlay; shopping/navigation unaffected.
5. Check light/dark, mobile, keyboard close, reduced-motion and no interference with cookies/checkout notices.
6. In browser network tools confirm GeoIP starts after `load`, credentials/referrer omitted, one request and no retry loop.
