import { XMLParser } from "fast-xml-parser";
import type { RetrievedLegalPassage } from "./legalResearch.policy";

const ECOURTS_API = "https://webapi.ecourtsindia.com";
const FETCH_TIMEOUT_MS = 12_000;
const MAX_RESPONSE_BYTES = 2_000_000;
const xmlParser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "@_", trimValues: true });

type Obj = Record<string, unknown>;
function obj(value: unknown): Obj | null { return value && typeof value === "object" && !Array.isArray(value) ? value as Obj : null; }
function string(value: unknown, max = 2_000): string | undefined {
  return typeof value === "string" && value.trim() && value.length <= max ? value.trim() : undefined;
}
function firstString(...values: unknown[]): string | undefined {
  for (const value of values) { const candidate = string(value); if (candidate) return candidate; }
  return undefined;
}
function safeHttps(value: unknown): string | undefined {
  const candidate = string(value, 4_000);
  if (!candidate) return undefined;
  try { const url = new URL(candidate); return url.protocol === "https:" && !url.username && !url.password ? url.toString() : undefined; }
  catch { return undefined; }
}
function allowedSourceHost(url: string | undefined, suffixes: readonly string[]): string | undefined {
  if (!url) return undefined;
  try {
    const hostname = new URL(url).hostname;
    return suffixes.some((suffix) => hostname === suffix || hostname.endsWith(`.${suffix}`)) ? url : undefined;
  } catch { return undefined; }
}
function array(value: unknown): unknown[] { return Array.isArray(value) ? value : value == null ? [] : [value]; }
function unwrapData(value: unknown): Obj {
  const root = obj(value) ?? {};
  return obj(root.data) ?? root;
}

async function fetchBounded(url: URL, headers: Record<string, string> = {}): Promise<Response> {
  const response = await fetch(url, { headers, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS), redirect: "error" });
  const declaredLength = Number(response.headers.get("content-length") ?? 0);
  if (declaredLength > MAX_RESPONSE_BYTES) throw new Error("SOURCE_RESPONSE_TOO_LARGE");
  if (!response.ok) throw new Error(`SOURCE_HTTP_${response.status}`);
  return response;
}

async function boundedText(response: Response): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) throw new Error("SOURCE_EMPTY_RESPONSE");
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_RESPONSE_BYTES) {
        await reader.cancel();
        throw new Error("SOURCE_RESPONSE_TOO_LARGE");
      }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  return Buffer.concat(chunks).toString("utf8");
}

async function fetchJson(url: URL, token?: string): Promise<unknown> {
  const response = await fetchBounded(url, {
    accept: "application/json",
    ...(token ? { authorization: `Bearer ${token}` } : {}),
  });
  const body = await boundedText(response);
  try { return JSON.parse(body); } catch { throw new Error("SOURCE_INVALID_JSON"); }
}

function passage(input: Omit<RetrievedLegalPassage, "authorizedForRequest" | "retrievedAt">): RetrievedLegalPassage {
  return { ...input, authorizedForRequest: true, retrievedAt: new Date().toISOString() };
}

function normalizeCnr(value: string): string | null {
  const cnr = value.trim().toUpperCase();
  return /^[A-Z0-9]{16}$/.test(cnr) ? cnr : null;
}

/** Search → detail → statutes using only eCourtsIndia Partner API documented endpoints. */
export async function retrieveECourtsIndia(input: { question: string; sourceVersion?: string }): Promise<RetrievedLegalPassage[]> {
  const token = process.env.ECOURTSINDIA_API_TOKEN?.trim();
  if (!token) throw new Error("ECOURTSINDIA_CREDENTIAL_REQUIRED");
  const query = input.question.trim().slice(0, 500);
  const cnrMatch = query.match(/\b[A-Z]{2,6}[A-Z0-9]{10,14}\b/i);
  const cnr = cnrMatch ? normalizeCnr(cnrMatch[0]) : null;
  const searchResults: Obj[] = [];
  if (cnr) {
    const detailUrl = new URL(`/api/partner/case/${encodeURIComponent(cnr)}`, ECOURTS_API);
    const detail = unwrapData(await fetchJson(detailUrl, token));
    searchResults.push({ cnr, detail });
  } else {
    const searchUrl = new URL("/api/partner/v2/search", ECOURTS_API);
    searchUrl.searchParams.set("query", query);
    searchUrl.searchParams.set("page", "1");
    searchUrl.searchParams.set("pageSize", "3");
    const response = unwrapData(await fetchJson(searchUrl, token));
    for (const result of array(response.results).slice(0, 3)) {
      const row = obj(result);
      const caseCnr = row ? normalizeCnr(String(row.cnr ?? "")) : null;
      if (row && caseCnr) searchResults.push({ ...row, cnr: caseCnr });
    }
  }

  const retrieved: RetrievedLegalPassage[] = [];
  for (const hit of searchResults.slice(0, 3)) {
    const caseCnr = normalizeCnr(String(hit.cnr ?? ""));
    if (!caseCnr) continue;
    let detail = obj(hit.detail);
    if (!detail) detail = unwrapData(await fetchJson(new URL(`/api/partner/case/${encodeURIComponent(caseCnr)}`, ECOURTS_API), token));
    const caseData = obj(detail.courtCaseData) ?? detail;
    const entity = obj(detail.entityInfo) ?? {};
    const petitioners = array(caseData.petitioners).filter((x): x is string => typeof x === "string");
    const respondents = array(caseData.respondents).filter((x): x is string => typeof x === "string");
    const caseTitle = firstString(hit.caseTitle, hit.title, [...petitioners, ...respondents].join(" v ")) ?? `Case ${caseCnr}`;
    const court = firstString(caseData.courtName, hit.courtName, hit.courtCode) ?? "Indian court (court not identified by provider)";
    const caseNumber = firstString(caseData.caseNumber, hit.registrationNumber, hit.caseNumber, caseCnr) ?? caseCnr;
    const orders = [...array(caseData.judgmentOrders), ...array(caseData.interimOrders)].map(obj).filter((x): x is Obj => !!x);
    const filesObj = obj(detail.files);
    const files = array(filesObj?.files).map(obj).filter((x): x is Obj => !!x);
    let text = files.map((file) => string(file.markdownContent, 500_000)).filter((x): x is string => !!x).join("\n\n");
    if (!text) {
      const caseTextFields = [caseData.caseDescription, caseData.summary, caseData.orderText, caseData.judgmentText]
        .map((x) => string(x, 500_000)).filter((x): x is string => !!x);
      text = caseTextFields.join("\n\n");
    }
    const sourceUrl = `https://ecourtsindia.com/cnr/${encodeURIComponent(caseCnr)}`;
    const originalCourtUrl = allowedSourceHost(safeHttps(firstString(caseData.courtRecordUrl, caseData.officialUrl, detail.officialUrl)), ["gov.in", "nic.in", "sci.gov.in"]);
    if (text) {
      retrieved.push(passage({
        id: `ecourts:${caseCnr}:record`, sourceId: "in.ecourtsindia", sourceVersion: input.sourceVersion ?? "eCourtsIndia Partner API",
        title: `${caseTitle} — ${court}`, text: text.slice(0, 8_000), sourceUrl: originalCourtUrl ?? sourceUrl,
        publisher: "eCourtsIndia (independent data provider; not government-authenticated)", documentType: orders.length ? "court_record_with_order_text" : "case_record",
        court, decisionDate: firstString(hit.decisionDate, orders[orders.length - 1]?.orderDate, entity.dateModified), caseNumber, cnr: caseCnr,
        sourceClass: "THIRD_PARTY",
      }));
    }
    // Cite the underlying order when its published original URL is present;
    // otherwise retain the partner order link and disclose the provider role.
    for (const order of orders.slice(0, 2)) {
      const filename = string(order.orderUrl, 300);
      if (!filename) continue;
      const partnerOrderUrl = `https://ecourtsindia.com/cnr/${encodeURIComponent(caseCnr)}/${encodeURIComponent(filename.replace(/^.*\//, ""))}`;
      const orderUrl = allowedSourceHost(safeHttps(order.originalUrl ?? order.courtUrl), ["gov.in", "nic.in", "sci.gov.in"]) ?? partnerOrderUrl;
      const md = files.find((file) => string(file.pdfFile, 300)?.includes(filename) || string(file.fileName, 300)?.includes(filename));
      const orderText = string(md?.markdownContent, 500_000);
      retrieved.push(passage({
        id: `ecourts:${caseCnr}:${filename}`, sourceId: "in.ecourtsindia", sourceVersion: input.sourceVersion ?? "eCourtsIndia Partner API",
        title: `${caseTitle} — ${court} — ${firstString(order.orderType, order.description) ?? "Court order"}`,
        text: orderText?.slice(0, 8_000) ?? `Order document is available from the provider. Open the source link to inspect the document; no judgment text was returned by the API.`,
        sourceUrl: orderUrl,
        publisher: "eCourtsIndia (independent data provider; verify against original court record)",
        documentType: firstString(order.orderType, order.description) ?? "order_or_judgment", court, decisionDate: firstString(order.orderDate), caseNumber, cnr: caseCnr,
        sourceClass: "THIRD_PARTY",
      }));
    }
    // Provisions endpoint supplies provider-reported statutes with India Code links.
    const provisionUrl = new URL(`/api/partner/case/${encodeURIComponent(caseCnr)}/provisions`, ECOURTS_API);
    const provisions = obj(unwrapData(await fetchJson(provisionUrl, token)));
    for (const [provisionIndex, provision] of array(provisions?.provisions).map(obj).filter((x): x is Obj => !!x).slice(0, 4).entries()) {
      const section = obj(provision.section); const sectionInfo = obj(section?.section);
      const act = obj(section?.act); const provisionText = string(sectionInfo?.text, 20_000);
      if (!provisionText) continue;
      retrieved.push(passage({
        id: `ecourts:${caseCnr}:provision:${String(provision.act_key ?? "")}:${String(provision.number ?? provisionIndex)}:${provisionIndex}`,
        sourceId: "in.ecourtsindia", sourceVersion: input.sourceVersion ?? "eCourtsIndia Partner API",
        title: `${string(act?.title) ?? string(provision.act_as_written) ?? "Statutory provision"}, section ${string(sectionInfo?.number) ?? string(provision.number) ?? ""}`,
        text: provisionText.slice(0, 8_000), sourceUrl: allowedSourceHost(safeHttps(sectionInfo?.url), ["indiacode.nic.in", "indiacode.ecourtsindia.com"]) ??
          allowedSourceHost(safeHttps(act?.url), ["indiacode.nic.in", "indiacode.ecourtsindia.com"]) ?? sourceUrl,
        publisher: "India Code link supplied by eCourtsIndia (independent data provider)", documentType: "statutory_provision_lead",
        caseNumber, cnr: caseCnr, sourceClass: "THIRD_PARTY",
      }));
    }
  }
  return retrieved;
}

type FeedConfig = { sourceId: string; name: string; url: string; publisher: string };
const FEEDS: readonly FeedConfig[] = [
  { sourceId: "in.sebi_rss", name: "SEBI", url: "https://www.sebi.gov.in/sebirss.xml", publisher: "Securities and Exchange Board of India" },
  { sourceId: "in.rbi_rss", name: "RBI Press Releases", url: "https://www.rbi.org.in/pressreleases_rss.xml", publisher: "Reserve Bank of India" },
  { sourceId: "in.rbi_rss", name: "RBI Notifications", url: "https://www.rbi.org.in/notifications_rss.xml", publisher: "Reserve Bank of India" },
];

function nseRssFeed(): FeedConfig | null {
  const configured = process.env.PLACEDON_NSE_RSS_URL?.trim();
  if (!configured) return null;
  try {
    const url = new URL(configured);
    if (url.protocol !== "https:" || !/(^|\.)nseindia\.(com|in)$/i.test(url.hostname) || url.username || url.password) return null;
    return { sourceId: "in.nse_rss", name: "NSE", url: url.toString(), publisher: "National Stock Exchange of India" };
  } catch { return null; }
}

function flattenFeedItems(parsed: unknown): Obj[] {
  const root = obj(parsed) ?? {};
  const rss = obj(root.rss); const channel = obj(rss?.channel);
  const feed = obj(root.feed);
  const entries = channel?.item ?? feed?.entry ?? root.item ?? [];
  return array(entries).map(obj).filter((item): item is Obj => !!item);
}
function itemLink(item: Obj): string | undefined {
  const link = item.link;
  if (typeof link === "string") return safeHttps(link);
  if (Array.isArray(link)) {
    const found = link.map(obj).find((entry) => entry?.["@_rel"] === "alternate") ?? obj(link[0]);
    return safeHttps(found?.["@_href"]);
  }
  return safeHttps(obj(link)?.["@_href"]);
}
function plainText(value: unknown): string {
  return typeof value === "string" ? value.replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim() : "";
}

/** Official feeds return headline/summary research leads, never the linked legal instrument itself. */
export async function retrieveOfficialRss(input: { sourceIds: readonly string[]; question: string; limit?: number }): Promise<RetrievedLegalPassage[]> {
  const selectedFeeds = [...FEEDS, ...(nseRssFeed() ? [nseRssFeed()!] : [])]
    .filter((feed) => input.sourceIds.includes(feed.sourceId));
  const matched: RetrievedLegalPassage[] = [];
  const queryTokens = [...new Set(input.question.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? [])];
  for (const feed of selectedFeeds) {
    const response = await fetchBounded(new URL(feed.url), { accept: "application/rss+xml, application/xml, text/xml" });
    const textBody = await boundedText(response);
    const parsed = xmlParser.parse(textBody);
    const items = flattenFeedItems(parsed);
    if (!items.length) throw new Error(`SOURCE_FEED_EMPTY:${feed.name}`);
    for (const item of items) {
      const title = plainText(item.title);
      const link = allowedSourceHost(itemLink(item), feed.sourceId === "in.sebi_rss"
        ? ["sebi.gov.in"]
        : feed.sourceId === "in.rbi_rss"
          ? ["rbi.org.in"]
          : ["nseindia.com", "nseindia.in"]);
      if (!title || !link) continue;
      const description = plainText(item.description ?? item.summary ?? item.content);
      const searchable = `${title} ${description}`.toLowerCase();
      const score = queryTokens.reduce((total, token) => total + Number(searchable.includes(token)), 0);
      if (queryTokens.length && score === 0) continue;
      const pubDate = firstString(item.pubDate, item.published, item.updated, item.date) ?? null;
      matched.push(passage({
        id: `${feed.sourceId}:${Buffer.from(link).toString("base64url").slice(0, 80)}`,
        sourceId: feed.sourceId, sourceVersion: `RSS retrieved ${new Date().toISOString()}`,
        title: `${feed.name}: ${title}`, text: description || `RSS entry only; open the original document for full text.`,
        sourceUrl: link, publisher: feed.publisher, documentType: "official_rss_research_lead",
        ...(pubDate ? { decisionDate: pubDate } : {}), sourceClass: "OFFICIAL",
      }));
    }
  }
  return matched.sort((a, b) => queryTokens.reduce((s, t) => s + Number(`${a.title} ${a.text}`.toLowerCase().includes(t)), 0) -
    queryTokens.reduce((s, t) => s + Number(`${b.title} ${b.text}`.toLowerCase().includes(t)), 0)).reverse().slice(0, Math.min(Math.max(input.limit ?? 10, 1), 20));
}

/** data.gov.in Catalog API is keyed and the resource UUID is supplied by operator setup. */
export async function retrieveMcaCompanyMaster(input: { question: string; limit?: number }): Promise<RetrievedLegalPassage[]> {
  const apiKey = process.env.DATA_GOV_IN_API_KEY?.trim();
  const resourceId = process.env.DATA_GOV_IN_COMPANY_MASTER_RESOURCE_ID?.trim();
  if (!apiKey || !resourceId) throw new Error("DATA_GOV_IN_CREDENTIAL_OR_RESOURCE_REQUIRED");
  const query = input.question.trim().slice(0, 160);
  const cin = query.match(/\b[A-Z0-9]{21}\b/i)?.[0];
  const url = new URL(`/resource/${encodeURIComponent(resourceId)}`, "https://api.data.gov.in");
  url.searchParams.set("api-key", apiKey);
  url.searchParams.set("format", "json");
  url.searchParams.set("limit", String(Math.min(Math.max(input.limit ?? 10, 1), 20)));
  url.searchParams.set("filters[CIN]", cin ?? query);
  const response = obj(await fetchJson(url));
  const records = array(response?.records).map(obj).filter((record): record is Obj => !!record);
  const searchedAt = new Date().toISOString();
  return records.map((record, index) => {
    const name = firstString(record.COMPANY_NAME, record.company_name, record.COMPANYNAME, record.name) ?? "Company record";
    const companyCin = firstString(record.CIN, record.cin, record.CORPORATE_IDENTIFICATION_NUMBER) ?? "Not provided";
    const text = Object.entries(record).filter(([, value]) => value !== null && value !== undefined)
      .map(([key, value]) => `${key}: ${String(value)}`).join("\n").slice(0, 8_000);
    return passage({ id: `mca:${companyCin}:${index}`, sourceId: "in.mca_company_master", sourceVersion: string(response?.updated_date) ?? `data.gov.in retrieved ${searchedAt}`,
      title: `${name} (${companyCin})`, text, sourceUrl: "https://data.gov.in/catalog/company-master-data",
      publisher: "Ministry of Corporate Affairs via Open Government Data Platform India", documentType: "company_master_data_record", sourceClass: "OFFICIAL" });
  });
}

