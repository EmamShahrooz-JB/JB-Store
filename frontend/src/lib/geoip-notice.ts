// Advisory only: country of the current connection is not proof that a VPN is enabled.
export const GEOIP_URL = "https://api.country.is/";
export const GEOIP_CACHE_KEY = "jb_geoip_country_v1";
export const GEOIP_NOTICE_KEY = "jb_geoip_notice_v1";
export const VPN_NOTICE_TEXT = "کاربر گرامی، برای استفاده بهتر و تجربه مطلوب‌تر از امکانات سایت، می‌توانید VPN خود را خاموش کنید.";
export type CountryStatus = "iran" | "foreign" | "unknown";
export type NoticeStorage = Pick<Storage, "getItem" | "setItem">;

// ISO 3166-1 alpha-2. Unknown/pseudo codes (XX, ZZ, T1, EU, etc.) must not trigger a notice.
const COUNTRIES = new Set(("AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW").split(" "));

export function countryStatus(value: unknown): CountryStatus {
  if (typeof value !== "string") return "unknown";
  const code = value.trim().toUpperCase();
  if (!COUNTRIES.has(code)) return "unknown";
  return code === "IR" ? "iran" : "foreign";
}

function read(storage: NoticeStorage | null, key: string): string | null {
  try { return storage?.getItem(key) ?? null; } catch { return null; }
}
function write(storage: NoticeStorage | null, key: string, value: string): void {
  try { storage?.setItem(key, value); } catch { /* Storage blocked/full: in-memory guards remain. */ }
}
function sessionStorageSafe(): NoticeStorage | null {
  try { return window.sessionStorage; } catch { return null; }
}

/** One lookup per tab session, including failure; concurrent callers share one bounded request. */
export function createCountryLookup(fetcher: typeof fetch, storage: NoticeStorage | null, timeoutMs = 3000): () => Promise<CountryStatus> {
  let pending: Promise<CountryStatus> | null = null;
  return () => {
    if (pending) return pending;
    pending = (async () => {
      const cached = read(storage, GEOIP_CACHE_KEY);
      if (cached === "iran" || cached === "foreign" || cached === "unknown") return cached;
      const controller = new AbortController();
      let timer: ReturnType<typeof setTimeout> | undefined;
      const request = async (): Promise<CountryStatus> => {
        const response = await fetcher(GEOIP_URL, {
          signal: controller.signal,
          mode: "cors",
          credentials: "omit",
          referrerPolicy: "no-referrer",
          cache: "no-store",
          redirect: "error",
        });
        if (!response.ok) return "unknown";
        const body: unknown = await response.json();
        return countryStatus(body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>).country : null);
      };
      let result: CountryStatus = "unknown";
      try {
        result = await Promise.race([
          request(),
          new Promise<CountryStatus>((resolve) => {
            timer = setTimeout(() => { controller.abort(); resolve("unknown"); }, timeoutMs);
          }),
        ]);
      } catch { /* Fail open: no toast, no retry loop, no impact on navigation. */ }
      finally { clearTimeout(timer); }
      // Never retain the visitor's IP or the response body; only this three-state result.
      write(storage, GEOIP_CACHE_KEY, result);
      return result;
    })();
    return pending;
  };
}

/** Claim before rendering, so remounts/StrictMode cannot duplicate the message. */
export function createNoticeGate(storage: NoticeStorage | null): () => boolean {
  let claimed = false;
  return () => {
    if (claimed || read(storage, GEOIP_NOTICE_KEY) === "1") return false;
    claimed = true;
    write(storage, GEOIP_NOTICE_KEY, "1");
    return true;
  };
}

let lookup: ReturnType<typeof createCountryLookup> | undefined;
let claim: ReturnType<typeof createNoticeGate> | undefined;
export function getVisitorCountry(): Promise<CountryStatus> {
  if (typeof window === "undefined") return Promise.resolve("unknown");
  lookup ??= createCountryLookup(window.fetch.bind(window), sessionStorageSafe());
  return lookup();
}
export function claimVpnNotice(): boolean {
  if (typeof window === "undefined") return false;
  claim ??= createNoticeGate(sessionStorageSafe());
  return claim();
}
