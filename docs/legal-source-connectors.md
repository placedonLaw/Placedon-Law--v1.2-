# Indian legal-source connectors

This document describes the source adapters wired into the native Placedon
legal-research route. They run only on the authenticated backend; the browser
receives citations and bounded evidence records, never provider credentials.

## Existing integration points

- `backend/src/modules/legal-research/legalResearch.policy.ts` owns the
  server-side source registry, rights and task gates.
- `backend/src/modules/legal-research/legalResearch.routes.ts` authenticates
  the caller, resolves chat/tenant access, and dispatches only selected source
  IDs in `/legal-research/runs`.
- `backend/src/modules/legal-research/legalResearch.runner.ts` validates
  evidence provenance before model generation. No new connector enables a
  model route or changes the Hyderabad-only generation gate.
- `backend/src/modules/legal-research/legalResearch.connectors.ts` implements
  backend-only provider calls and normalizes returned metadata to
  `RetrievedLegalPassage`.
- `backend/src/modules/source-documents/` is the separate viewer/citation
  registry for chat/MCP source documents. These legal-research adapters do not
  create persistent external source-document identities; they save selected
  evidence in the existing legal-research run result.
- Workers use the DB queue and BullMQ. There was no existing source-specific
  scheduled-ingestion job. This implementation is bounded query-time retrieval,
  not a background corpus synchronization service.

## Connected adapter behavior

### eCourtsIndia Partner API

Uses documented `GET /api/partner/v2/search`, `GET /api/partner/case/{cnr}`,
and `GET /api/partner/case/{cnr}/provisions` endpoints at
`https://webapi.ecourtsindia.com`. If the query contains a 16-character CNR,
the adapter reads that case directly; otherwise it searches full text, loads up
to three case records, and reads up to four available statutory provisions per
case. This bounds search fan-out to one search plus at most three case-detail
and three provision requests (up to seven requests); a direct CNR lookup uses
one detail and one provision request. Order text is
used only when `files[].markdownContent` is present in the case response. The
adapter does not call on-demand AI-summary, PDF conversion, refresh, legal
check, or any other metered endpoint. Where order text is absent, it returns a
clearly labeled provider-record lead with a source link, not invented judgment
text. Provisions are provider-reported and link to the URL returned for India
Code when present.

Every item labels eCourtsIndia as an independent third-party data provider,
retains CNR/case number/court/date/document type and retrieval time, and uses
the API provider's case/order URL unless the response supplies a valid HTTPS
original court URL. Verify against the court portal before relying on it.

Required server settings:

- `ECOURTSINDIA_API_ENABLED=true` (explicit operator opt-in; defaults off)
- `ECOURTSINDIA_API_TOKEN`
- `PLACEDON_SOURCE_ECOURTSINDIA_RIGHTS_APPROVED=true` only after an operator
  has reviewed the current vendor terms, processing geography, commercial use,
  display, retention and pricing. The source remains disabled by default.

The token must be stored in the backend secret manager/runtime environment.
No browser exposure and no provider-response logging are implemented.

### SEBI and RBI RSS

SEBI's documented feed is `https://www.sebi.gov.in/sebirss.xml`. RBI's RSS page
links the Press Releases and Notifications feeds at
`https://www.rbi.org.in/pressreleases_rss.xml` and
`https://www.rbi.org.in/notifications_rss.xml`. The adapters return headline,
feed summary, publisher, feed date, retrieval time and the original item URL.
These are research leads, not the circular/notification/judgment itself; the
UI labels them as such. It does not fetch the linked document.

Each feed requires its own operator setting before it is listed as available:

- `PLACEDON_SOURCE_SEBI_RSS_RIGHTS_APPROVED=true`
- `PLACEDON_SOURCE_RBI_RSS_RIGHTS_APPROVED=true`

These are configuration acknowledgements, not a substitute for legal review
of applicable terms. Evidence results are persisted in legal-research run
history, so confirm that retention is allowed before enabling either source.

### NSE RSS

NSE's official page documents category-specific RSS links, but the retrieved
documentation does not provide a stable direct feed URL. The adapter therefore
requires `PLACEDON_NSE_RSS_URL`, validates HTTPS and an `nseindia.com` or
`nseindia.in` hostname, and does not guess a feed path. The operator must copy
the direct URL from NSE's RSS control and review its data usage policy before
setting `PLACEDON_SOURCE_NSE_RSS_RIGHTS_APPROVED=true`.

### MCA Company Master Data

Uses the official data.gov.in resource API and the Company Master Data dataset,
which identifies the Ministry of Corporate Affairs as contributor and is
released under the Government Open Data License-India. It returns fields from
the matched company record, the catalog URL, issuing organization, retrieval
timestamp and dataset version when returned by the API.

Required server settings:

- `DATA_GOV_IN_API_KEY` (generate through the official catalog API page)
- `DATA_GOV_IN_COMPANY_MASTER_RESOURCE_ID` (copy the resource UUID from that
  API page; do not use the catalog slug or API-page UUID unless it is the
  resource UUID displayed there)

The implementation makes a filtered lookup using the CIN or company query;
confirm the live resource's field names against its current API schema before
staging enablement.

## Explicitly not connected

- CBIC, BSE, India Code, e-Gazette, Supreme Court, High Court and tribunal
  portal entries remain portal links, not searched sources. No undocumented
  API or access-control bypass is used.
- NSE is not available until its exact RSS URL and applicable data terms are
  configured.
- BSE and commercial legal databases need a documented vendor adapter and
  applicable agreement/rights before retrieval or display.
- There is no scheduled ingestion/indexing of RSS or court records in this
  change; feeds and APIs are queried live within a selected research run.

## Safety and runtime behavior

- Source IDs are server-owned; users cannot turn a listed-but-disabled portal
  into a connected source by supplying its ID.
- eCourtsIndia and RSS rights settings are separate from the model approval
  gate. A source credential alone does not authorize processing or retention.
- Provider calls use bounded timeouts and response sizes. Errors are recorded
  as stable status codes without provider response bodies or credentials.
- The application returns evidence-only results if the approved Hyderabad
  model is unavailable. RSS entries remain labeled as leads; case content is
  not represented as government-authenticated through eCourtsIndia.
- No live vendor API call was made during implementation. Tests use mocked
  provider responses. Configure staging credentials and rights only after the
  human checks above, then run a synthetic integration query.
