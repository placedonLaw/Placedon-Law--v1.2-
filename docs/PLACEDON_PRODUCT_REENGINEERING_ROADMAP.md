# Placedon product reengineering roadmap

**Updated:** 4 December 2026  
**Scope:** Harness, legal answers, firm workflows, drafting, Word, and product identity.

## Product rule

Keep the useful Mike-derived workspace as Placedon's product shell. Put legal
decisions, permissions, source selection, model routing, evidence, and review
state behind one Placedon Harness contract in the existing backend. The
frontend should express that contract; it must not choose a model or pretend a
source, workflow, or document operation succeeded.

The user-facing brand is Placedon. The current web app already uses the
Placedon mark and name in its shared logo and page metadata, and the full-screen
loader is unbranded. Internal package/API names still include `@mike/*` and
`mikeApi`; those are implementation identifiers. Rename them in a measured
compatibility migration, not with a blind global replacement. Keep required
upstream licence and attribution notices.

## One request path, several controlled capabilities

```text
Matter + user request + selected files/sources
  -> authenticated tenant/matter authorization
  -> Harness preflight: task, permitted data, region, budget, model capability
  -> deterministic parsing / extraction / exact lookup
  -> eligible source adapters and document retrieval
  -> evidence normalization, ranking, deduplication, and coverage check
  -> optional task-specific model call after policy gates
  -> structured claims or proposed document edits
  -> deterministic citation / schema / diff validation
  -> saved run, source manifest, audit record, and lawyer review state
```

Use a typed outcome at every stage: `COMPLETED`, `PARTIAL`, `NEEDS_INPUT`,
`BLOCKED`, or `FAILED`, with a stable reason, retryability, and trace events.
Only backend-emitted events appear as progress. A missing provider must produce
retrieved evidence plus a clear blocked state, not a fabricated legal answer.

The Harness is a policy and orchestration layer, not a single newly-trained
foundation model. Route each task to one authorized capability based on task,
data class, processing region, quality requirement, and cost ceiling. Do not
fan client data out to every configured LLM, silently fall back across regions,
or escalate to a larger model without a rule and budget. Mike's general model
registry can remain for non-legal workspace features; legal actions use the
separate server-owned legal policy gate.

## Feature contracts lawyers should experience

### Ask and Deep Research

- Ask is the default conversation; the composer has no redundant Ask mode
  button. Deep Research is a separate compact toggle and returns to Ask when
  switched off.
- The `+` menu contains uploads, saved matter files, approved research sources,
  workflows, and firm playbooks. Selected items remain visible beside the
  prompt and in the submitted turn.
- A request shows the matter, data sources actually queried, time/version,
  evidence coverage, citations attached to each claim, contrary or missing
  authority, and the reason an action was blocked.
- Deep Research creates a bounded plan with issue decomposition, per-source
  searches, search limits, and stopping rules. It never reports a source as
  searched unless its adapter returned records. It produces an evidence report
  for review, not a final legal determination.

### Firm workflows and templates

- Firms own versioned workflow definitions, templates, clause banks, review
  checklists, and fallback wording. An administrator can clone a Placedon
  starter workflow, scope it to a practice group/matter type, test it on
  synthetic examples, and publish a numbered version.
- A run pins the workflow/template version, input document versions, matter,
  policy snapshot, and model/source manifest. Later edits never rewrite old run
  history.
- Workflow steps declare input/output schemas, required tools, conditional
  branches, human approval gates, retry policy, and owner. Failed steps resume
  from persisted artifacts; external delivery/signature steps require explicit
  human action.
- NDA review is a concrete starter workflow: identify parties, purpose,
  confidential-information scope, exclusions, term/survival, permitted
  disclosures, security/return, remedies, governing law/venue, and deviations
  from the firm's approved template. Each finding links to the source clause
  and states uncertainty; it does not output a generic “safe/unsafe” verdict.

### Drafting and Microsoft Word

- Drafts start from an authorized firm template or approved precedent and
  matter facts explicitly provided or retrieved with permission.
- Produce structured sections and clause-level source links. Validate required
  fields, defined terms, cross-references, dates, party names, and internal
  consistency before showing a proposed draft.
- Editing returns anchored diffs with original text, proposed text, rationale,
  supporting evidence, and accept/reject controls. Applying changes creates a
  new immutable document version and audit event; never silently overwrite the
  original.
- The Word add-in must bind the same authenticated user, matter, and document
  version as the web app. It must preserve paragraph/table structure, use
  supported Word track-changes operations where available, report stale
  selections, and recover cleanly from save conflicts/offline state.

### Bulk and tabular review

- Intake records upload, virus/type validation, OCR/extraction, page count,
  indexing, and review-ready as separate persisted states with per-file errors.
- A review table defines typed columns and validation rules. Every cell retains
  document, page/span, extraction method, confidence, source version, and review
  state. Low-confidence or conflicting values are routed to a human rather
  than guessed.
- Batch work uses bounded queues, idempotency keys, tenant-aware concurrency,
  cancellation, resumable checkpoints, and backpressure. The UI shows processed,
  failed, and pending counts instead of one ambiguous spinner.

## Implementation gates (in order)

1. **Conversation truth and usability:** implicit Ask default; one Deep Research
   toggle; visible selected sources; clear per-request status and recoverable
   outcomes. Verify desktop/mobile and keyboard interaction.
2. **Matter identity and Harness contract:** bind every request to the
   authenticated actor, tenant, matter, document versions, and a policy
   snapshot. Exercise cross-tenant, missing-context, replay, timeout, and retry
   cases. Do not use a fixed shared service identity for user work.
3. **Firm playbooks/templates:** persist tenant-owned definitions, immutable
   versions, permissions, test mode, publication, run traces, and failed-step
   retry. Deliver NDA review as the first measured workflow.
4. **Draft lifecycle:** add persisted draft create/list/get, conflict detection,
   anchored diff, accept/reject, version history, export, and authenticated
   reviewer identity. Every mutation has audit evidence and matter ACL tests.
5. **Word parity:** verify sign-in, matter selection, selected-text context,
   redline preview, accept/reject, version save, conflict recovery, and reload
   against a real Word host. A web mock does not pass this gate.
6. **Source expansion:** add one source adapter only after its lawful access,
   permitted AI processing/display/cache/retention, region, freshness, and
   corrections process are documented. Start with an official public-law
   adapter or licensed court provider; keep disconnected rows non-selectable.
7. **Model evaluation and controlled rollout:** compare the same lawyer-reviewed
   Indian corporate-law benchmark across eligible model routes. Gate on exact
   authority/citation precision, evidence coverage, unsupported-claim rate,
   abstention quality, latency, and cost per verified task. Roll out per tenant
   with audit, monitoring, and rollback.

Each gate ends only when its tests, user-visible state, API contract, and
deployment evidence agree. Never mark a whole feature complete because its
screen renders.

## Current evidence and first execution slice

- The web app already has matter/project surfaces, document library, Playbooks,
  Workflows, tabular review, a DOCX review UI, and a Word add-in. This roadmap
  does not claim that each is integrated or production-ready.
- The current `backend/src/modules/drafts/drafts.routes.ts` exposes authenticated
  listing only; generic document routes provide detail, version, and edit
  resolution operations. The Draft screen still needs an end-to-end contract
  audit across those routes, including persisted create, conflicts, and
  authenticated reviewer identity, before it can be called complete.
- Tracked-change accept/reject now records the authenticated resolver on a
  confirmed resolution. The route preflights the new column before touching
  document bytes, and a missing DOCX change returns a conflict without guessing
  status or reviewer. Historical rows remain unattributed. The additive
  migration is included in this change but has not been applied to staging
  or production. The storage-version swap and edit-status write now run in one
  database RPC transaction with an active-version compare-and-swap. A lost RPC
  response is reconciled from both durable rows; if the outcome is still
  uncertain, the uploaded object is retained and the action fails visibly.
  Staging has not applied or verified the migration yet.
- The native legal research route stores authenticated runs and can retrieve
  the bundled attributed legislation corpus. Its generation policy remains
  fail-closed because a Hyderabad model route is not attested. Live web and
  judgment connectors remain unconfigured.
- As of this change, remove the extra Ask pill from the conversation composer.
  Ask remains implicit; clicking the active Deep Research control returns to
  Ask and clears research-only source selection/consent. The source chip and
  persisted run manifest continue to show which sources were requested.
- The web brand asset sweep found only the Placedon mark; shared page metadata
  says Placedon and the loader is neutral. This change renames the page-layout
  symbol to `PlacedonAppLayout`; it does not mass-rename internal package names
  or remove attribution.
- The browser-tab SVG and favicon now use the same Placedon mark as the shared
  app header, eliminating the unrelated spinner mark from browser chrome.
- Assistant response and subagent status marks now use the Placedon brand mark
  in both web and Word surfaces; the organization logo placeholder uses a
  neutral building icon. The old Mike spinner component and its shared alias
  were removed. Internal package and API identifiers remain a separate,
  compatibility-sensitive migration.
- The desktop app source icon and packaged PNG/ICNS now use the supplied
  Placedon mark. The bundle still includes upstream source/license notices as
  required; those are provenance documents, not user-facing product branding.
- Accept/reject now creates a new immutable version and retains the prior
  version bytes. The version-number allocator includes every provenance type,
  including review-created versions and soft-deleted history, so the next
  ordinary upload cannot reuse a number. A PostgreSQL assertion covers this
  sequence; it is part of the local stack test and has not run here because
  Docker is unavailable.

## External product references

These vendor pages are product descriptions and interaction references, not
independent proof of accuracy or performance:

- Harvey, [complex document drafting and editing](https://www.harvey.ai/blog/building-an-agent-for-complex-document-drafting-and-editing),
  [research guide](https://www.harvey.ai/blog/ai-for-legal-research-guide),
  and [citation verification](https://www.harvey.ai/blog/how-harvey-is-building-reviews-and-verification).
- Legora, [Editor](https://legora.com/product/editor),
  [Workflows](https://legora.com/product/workflows), and
  [Word Add-in](https://legora.com/product/word-add-in).
- Product patterns worth validating for Placedon: tie research and drafting to
  the documents and matter context already in use; make citation/source
  verification visible; let a lawyer accept or reject anchored edits; version
  firm playbooks and templates; and keep Word edits in a reviewable workflow.
  These map to the evidence manifest, immutable versions, firm-owned workflow
  definitions, and Word acceptance gate above. They are interaction patterns,
  not claims that the competitors' systems prove legal correctness. Placedon's
  differentiation must come from India-specific source rights, corpus quality,
  matter-level provenance, and measured Indian corporate-law evaluations.
- For Indian-source candidates, licences, and research methods, see
  [Placedon Indian legal research sources](research/PLACEDON_INDIA_LEGAL_RESEARCH_SOURCES.md).
