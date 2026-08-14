// Federal opportunity source adapters.
//
// Endpoints confirmed against public docs (verify params/keys against current docs
// before relying — federal APIs drift, and some require a data.gov / SAM API key):
//   SAM.gov Get Opportunities:  https://api.sam.gov/opportunities/v2/search   (api_key)
//     docs: https://open.gsa.gov/api/get-opportunities-public-api/
//   Grants.gov Search2 (POST):  https://api.grants.gov/v1/api/search2
//     docs: https://grants.gov/api/common/search2
//   SBIR.gov Solicitations:     https://www.sbir.gov/api/solicitations   (open, no key)
//     docs: https://www.sbir.gov/data-resources
//
// SAM is LIVE (searchSam). SBIR + Grants remain stubs for now — see below.
// Each adapter returns a normalized Opportunity[].

export type Opportunity = {
  source: "sam" | "sbir" | "grants";
  external_id: string;
  title: string;
  agency?: string;
  url?: string;
  close_date?: string; // ISO date YYYY-MM-DD (opportunities.close_date is a DATE column)
  set_aside?: string; // e.g. "SDVOSB"
  naics?: string;
  summary?: string;
  fit_score?: number; // VRL relevance: #matched keywords (+ SDVOSB bonus)
  matched_keywords?: string[];
};

export type OppQuery = {
  keywords?: string; // e.g. "autonomic regulation"
  naics?: string;
  set_aside?: string; // "SDVOSB"
  posted_from?: string; // MM/dd/yyyy for SAM
  posted_to?: string;
};

/**
 * Raised when SAM.gov rejects the API key (HTTP 401/403 or an API_KEY_* body, or
 * a missing key). It must NEVER be swallowed into empty results — the sweep turns
 * it into an escalation ("SAM_API_KEY expired — rotate it") so a dead key is
 * visible instead of silently looking like "no opportunities found".
 */
export class SamAuthError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
    this.name = "SamAuthError";
  }
}

// VRL relevance signal. An opportunity must match at least one of these (in its
// title) to be kept — this is what makes the results VRL-specific rather than the
// full firehose of SDVOSB set-asides.
export const VRL_KEYWORDS = [
  "autonomic",
  "human performance",
  "readiness",
  "neuro",
  "wearable",
  "physiological",
  "cognitive",
];

const SAM_SEARCH_URL = "https://api.sam.gov/opportunities/v2/search";
// SAM caps page size at 1000. One page comfortably covers the SDVOSB set-aside
// volume in a 90-day window; if totalRecords exceeds this we log the shortfall
// (see searchSam) rather than silently pretending we scanned everything.
const SAM_PAGE_LIMIT = 1000;
const SAM_WINDOW_DAYS = 90; // default postedFrom..postedTo lookback

function mmddyyyy(d: Date): string {
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(d.getUTCDate()).padStart(2, "0");
  return `${mm}/${dd}/${d.getUTCFullYear()}`;
}

/** Map the tool's free-form set_aside to a SAM typeOfSetAside code. */
function setAsideCode(setAside?: string): string {
  if (!setAside) return "SDVOSBC"; // default: SDVOSB set-aside
  return /sdvosb/i.test(setAside) ? "SDVOSBC" : setAside;
}

function isSdvosb(o: any): boolean {
  const code = String(o.typeOfSetAside ?? "");
  const desc = String(o.typeOfSetAsideDescription ?? "");
  return code.toUpperCase().startsWith("SDVOSB") || /service-disabled veteran/i.test(desc);
}

function matchedKeywords(title: string): string[] {
  const hay = title.toLowerCase();
  return VRL_KEYWORDS.filter((k) => hay.includes(k));
}

function normalizeSam(o: any, matched: string[]): Opportunity {
  const deadline = o.responseDeadLine ? String(o.responseDeadLine).slice(0, 10) : undefined;
  const setAside = o.typeOfSetAsideDescription ?? o.typeOfSetAside ?? undefined;
  const summaryBits = [o.type, setAside, o.naicsCode ? `NAICS ${o.naicsCode}` : null]
    .filter(Boolean)
    .join(" · ");
  return {
    source: "sam",
    external_id: String(o.noticeId),
    title: o.title ?? "(untitled)",
    agency: o.fullParentPathName ?? undefined,
    url: o.uiLink ?? undefined,
    close_date: deadline,
    set_aside: setAside,
    naics: o.naicsCode ?? undefined,
    summary: summaryBits || undefined,
    // Fit: one point per matched VRL keyword, +1 for being an SDVOSB set-aside.
    fit_score: matched.length + (isSdvosb(o) ? 1 : 0),
    matched_keywords: matched,
  };
}

export async function searchSam(q: OppQuery): Promise<Opportunity[]> {
  const key = process.env.SAM_API_KEY;
  if (!key) {
    // Treat a missing key like an auth failure so it escalates, not empties.
    throw new SamAuthError(0, "SAM_API_KEY is not set");
  }

  const now = new Date();
  const from = q.posted_from ?? mmddyyyy(new Date(now.getTime() - SAM_WINDOW_DAYS * 86400_000));
  const to = q.posted_to ?? mmddyyyy(now);

  const url = new URL(SAM_SEARCH_URL);
  url.searchParams.set("api_key", key);
  url.searchParams.set("postedFrom", from); // required by SAM
  url.searchParams.set("postedTo", to); // required by SAM
  url.searchParams.set("limit", String(SAM_PAGE_LIMIT));
  url.searchParams.set("ptype", "o,p,k"); // solicitation, presolicitation, combined synopsis
  url.searchParams.set("typeOfSetAside", setAsideCode(q.set_aside));
  if (q.naics) url.searchParams.set("ncode", q.naics);

  const res = await fetch(url);
  const body = await res.text();

  // Auth failures: 401/403, or an API_KEY_* error body (SAM returns an HTML page
  // like "<h1>API_KEY_INVALID</h1>" for a bad/expired key). Surface, never empty.
  if (res.status === 401 || res.status === 403 || /API_KEY_(INVALID|MISSING|DISABLED|EXPIRED)/i.test(body)) {
    throw new SamAuthError(res.status, `SAM.gov auth failed (HTTP ${res.status}): ${body.slice(0, 200)}`);
  }
  if (!res.ok) {
    // Non-auth transient failure (429/5xx/etc). Don't escalate; let the sweep
    // treat SAM as empty this round, but make the failure visible in logs.
    console.warn(`[searchSam] non-auth failure HTTP ${res.status}: ${body.slice(0, 200)}`);
    return [];
  }

  let json: any;
  try {
    json = JSON.parse(body);
  } catch {
    console.warn(`[searchSam] unparseable response: ${body.slice(0, 200)}`);
    return [];
  }

  const rows: any[] = json.opportunitiesData ?? [];
  const total: number = json.totalRecords ?? rows.length;
  if (total > SAM_PAGE_LIMIT) {
    console.warn(
      `[searchSam] ${total} SDVOSB set-asides in window; scanned first ${SAM_PAGE_LIMIT} (page cap). ` +
        `Narrow the window or add pagination for full coverage.`,
    );
  }

  // Keep only SDVOSB set-asides that also match a VRL keyword in the title.
  const out: Opportunity[] = [];
  for (const o of rows) {
    if (!o.noticeId || !isSdvosb(o)) continue;
    const matched = matchedKeywords(o.title ?? "");
    if (!matched.length) continue;
    out.push(normalizeSam(o, matched));
  }
  return out;
}

export async function searchSbir(_q: OppQuery): Promise<Opportunity[]> {
  // STUB — wire once SAM is proven. SBIR.gov solicitations API is open (no key):
  //   const url = new URL("https://www.sbir.gov/api/solicitations");
  //   if (_q.keywords) url.searchParams.set("keyword", _q.keywords);
  //   url.searchParams.set("open", "1");
  //   const res = await fetch(url); const json = await res.json();
  //   return (json ?? []).map(normalizeSbir);
  return [];
}

export async function searchGrants(_q: OppQuery): Promise<Opportunity[]> {
  // STUB — wire once SAM is proven. Grants.gov Search2 (POST):
  //   const res = await fetch("https://api.grants.gov/v1/api/search2", {
  //     method: "POST", headers: { "Content-Type": "application/json" },
  //     body: JSON.stringify({ keyword: _q.keywords ?? "", oppStatuses: "posted" }),
  //   });
  //   const json = await res.json();
  //   return (json.data?.oppHits ?? []).map(normalizeGrants);
  return [];
}

export async function searchAllSources(q: OppQuery): Promise<Opportunity[]> {
  const results = await Promise.allSettled([searchSam(q), searchSbir(q), searchGrants(q)]);
  // A SAM auth error must propagate (→ escalation), not be flattened away.
  for (const r of results) {
    if (r.status === "rejected") {
      if (r.reason instanceof SamAuthError) throw r.reason;
      console.warn(`[searchAllSources] source failed: ${r.reason?.message ?? r.reason}`);
    }
  }
  return results.flatMap((r) => (r.status === "fulfilled" ? r.value : []));
}
