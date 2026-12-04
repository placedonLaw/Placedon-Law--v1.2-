# Placedon conversation UI plan

**Updated:** 3 December 2026  
**Scope:** conversation and research entry points in the Mike-derived Placedon frontend.

## Product direction

Build one calm, matter-aware workspace for asking, researching, reviewing evidence,
and turning verified work into drafts. Keep Ask as the default. Make Deep Research
an explicit second action. Keep documents, approved sources, workflows, and
playbooks in one Files & sources menu. Every control must reflect a real backend
capability and its current availability; a disabled integration must be explained
in the interface rather than presented as usable.

Use Harvey and Legora as workflow references, not as visual templates. Retain
Placedon's own liquid-glass surfaces, Lucide icon family, Indian-law focus, source
rights checks, and backend status contracts.

## What the product references teach us

- Harvey's Threads let a lawyer ask, analyze, and draft in one continuing context.
  Uploaded documents and selected knowledge sources stay attached to the work,
  answers link back to exact sources, and Global Search, History, and Library make
  past work reusable. Its Vault and Workflows make bulk review a connected path
  from documents to structured outputs.
- Legora's Assistant uses `@` context and `/` skills; its Workflows connect search,
  drafting, review, and extraction. Its Editor carries analysis into working drafts.
  Tabular Review exposes reasoning and source documents at cell level and supports
  review controls. Lists keep owners, statuses, and exact source links together.

The shared lesson is continuity with visible provenance: lawyers should see what
the system used, what it could not use, what needs review, and where the result can
go next.

## Proposed conversation experience

### 1. Composer and context

- Keep Ask as the implicit default with no redundant Ask mode button; expose
  Deep Research as a separate, unmistakable toggle that returns to Ask when
  switched off.
- Put uploads, saved documents, approved legal sources, workflows, and playbooks
  under the Files & sources control. Add a selected item count after agreeing on
  which attachments (documents, sources, excerpts, workflows) the count includes.
- Add an explicit matter/project context selector only when it can bind to the
  existing project and chat APIs. Show the active workspace and matter scope before
  a question is sent; never imply a matter was selected when it was not.
- Show research readiness beside the Deep Research control. Explain whether the
  source-status check is loading, failed, or missing an approved source/model.
- Keep public web consent per question and show that web results are research leads,
  not verified court or statutory records.

### 2. Answer and evidence

- Start with a short answer summary, then conclusions and practical next steps.
- Put citations beside the claims they support. A citation opens the exact passage,
  document/page, court, date, and source status when that information is available.
- Offer a compact “How this answer was built” trace with query, sources searched,
  model/region policy status, verification steps, and limitations.
- Distinguish no answer, partial evidence, unsupported claims, and a completed result.
  Give safe retry or source-setup guidance without presenting a refusal as a legal
  finding.
- Preserve the current legal-review boundary: AI output remains a draft for lawyer
  verification, and generated work is never silently marked approved.

### 2A. Completed-answer screen, based on the new reference

When a response finishes, keep it in the same conversation and transition the
streaming answer into a calm result layout. Do not replace the conversation or
move the lawyer into a separate results page.

1. **Answer first:** show the answer/status label and short response. Keep inline
   citation markers attached to the claims they support. Partial, blocked, failed,
   and lawyer-review results retain their own labels; none should look like a
   successful legal conclusion.
2. **Evidence summary:** place one compact card below the answer, such as
   “Sources · 4 documents · 16 citations”. Count sources and citations separately.
   Clicking it opens the exact source passages, source type, retrieval time, and
   access/rights state available from the response. Never display “web search” as
   a source unless a web connector actually ran.
3. **Action row:** offer Copy immediately. Show Export, Rewrite, and Open in editor
   only when their real backend operation is available for this result. Rewrite
   must preserve citations and review state; Open in editor creates an unapproved
   draft and carries the source links forward. Keep feedback controls only if a
   persisted feedback endpoint exists.
4. **Follow-ups:** after a completed or partial answer, show up to four concise,
   evidence-linked next questions. A click places the question into the composer
   for editing before sending. Do not invent follow-ups in the browser; the API
   must return them or the UI omits this section.
5. **Next turn:** keep the composer anchored below the answer and follow-ups. It
   returns to the normal Ask state, keeps the active matter and permitted context,
   and starts a new turn in the same chat. Focus remains in the composer only
   when that does not steal focus from a user-initiated source/action dialog.

### Post-answer contract and delivery gates

- **Already represented in the client:** Placedon results carry status, claims,
  inline citation references, an evidence envelope, source checks, and a compact
  workflow trace. Standard chat messages already support citations and Copy.
- **UI can use now:** render the evidence envelope and status data already returned;
  distinguish citation count from unique source count. Keep “How this answer was
  built” for the detailed trace.
- **Backend contract needed:** optional `suggested_followups` with text and evidence
  reference IDs; a persisted feedback operation; export/draft operations that
  accept the answer and source references and return a persisted artifact ID.
  Do not substitute client-only state for those operations.
- **Not yet verified:** export, rewrite, feedback, and editor handoff for a Placedon
  legal result. Keep these actions hidden until the corresponding authorized API
  flow is mapped and tested end to end.
- **Streaming transition:** while running, show status/steps only as emitted by the
  backend. Reveal completed-answer actions only after the run has settled; if the
  outcome is partial or blocked, retain its explanation and safe retry path.

### 3. Continue the work

- Let a lawyer save verified findings into a draft, chronology, issue list, or
  review table only through existing backend operations.
- Carry source links and matter context into the next tool. For tabular review,
  require each extracted value to retain its originating document/passage and
  review state.
- Make workflow runs visible as understandable steps with status, outputs, and
  retry/recovery at the failed step. Human approval stays explicit for legal
  conclusions and external delivery.

### 4. Focused document-drafting workspace

For drafting and document-review work, use the attached Word screenshot as a
layout reference: keep the document as the primary work surface and place a
focused Placedon assistant panel beside it. Do not turn this into another general
dashboard.

- **Desktop layout:** document canvas takes roughly 68–72% of the usable width;
  assistant panel takes 28–32%, with an adjustable divider and collapse control.
  The document remains readable while the assistant stays available.
- **Panel header:** show Placedon and the active client/matter. Matter changes must
  use the existing authorized project/matter context and clear any context that
  is no longer permitted.
- **Document context:** show the selected document and version, plus the selected
  paragraph/page range when a lawyer asks about or edits a passage. Keep this
  context visible in the panel and removable by the user.
- **Drafting modes:** keep Ask, Edit, and Draft as clear task choices in the
  composer. Ask explains or researches; Edit proposes changes to selected text;
  Draft creates a new document from an approved template and matter context. A
  mode change must invoke its corresponding backend operation, not just change a
  label.
- **Workflow cards:** show available playbooks/workflows near the top of an empty
  panel—for example, review, fill a template, redact, or translate—only when the
  workspace actually has that operation configured. Load them from the existing
  workflow/playbook catalog; show unavailable integrations as unavailable.
- **Proposed edits:** return changes as a reviewable diff with source/context
  references and actions such as Review changes, Apply selected, and Discard.
  Never overwrite the document silently. Applying creates a new document version
  with actor, time, source references, and change audit preserved.
- **After a drafting response:** keep the answer, citations, and review actions in
  the panel. Opening a source or selecting a citation navigates the document
  canvas to its passage; accepting a proposed edit updates the version and keeps
  the panel in the same matter.
- **Small screens:** replace the side-by-side layout with Document and Assistant
  tabs. Preserve the selected version and selection when switching tabs.

**Backend gates:** the editor must provide an authorized document/version ID and
selection range; draft/edit APIs must return a persisted revision or patch and a
review state; apply/discard must be concurrency-safe and auditable. Until those
contracts are confirmed end to end, render workflow cards and edit controls only
for operations that already work, and do not mock a Word document editor.

## Backend-aware delivery order

| Priority | Change | Backend contract / gate | Status |
| --- | --- | --- | --- |
| P0 | Make Files & sources discoverable and keep its real menu actions | Existing document, workflow, playbook, and legal-source APIs | Implemented: visible label added; menu remains backed by existing actions and opens below the composer when space allows. |
| P0 | Explain Deep Research readiness and blocked/partial states | Existing source-status and answer-readiness state from the legal-research client | Implemented: status is visible and the selected-mode message distinguishes checking, outage, saved attempt, and not-ready states. |
| P0 | Remove model choice from the conversation composer | Chat API resolves the model from saved chat/profile settings and validates provider access server-side | Implemented: composer no longer shows a model picker or sends a client-selected model. This uses the existing server resolution path; a unified harness router for ordinary Ask is not verified in this worktree. |
| P1 | Add matter/project context to the composer | Existing project/chat identity and authorization; no new identity source | Next: design against current chat/project APIs before adding a selector. |
| P1 | Show a truthful count of attached context | Existing composer attachment/source selection state; define count semantics first | Next: include documents and sources without silently omitting workflows, excerpts, or uploads in progress. |
| P1 | Improve source picker with jurisdiction, source type, rights, connection, and selection state | Approved source registry only; no catalog item may appear connected unless it is | Next: preserve provider logos/icons only when the provider integration is real. |
| P1 | Make answer evidence one-click inspectable and add a compact trace | Existing citations, legal research run, evidence, and verification response data | Next: map each UI field to returned backend data; omit unavailable fields. |
| P1 | Add a Word-style focused drafting workspace | Authorized document/version context, selection anchors, persisted draft revision, and audited apply/review operations | First layout pass implemented: opening the existing document panel gives the document about 70% width on the left and keeps chat on the right. This is not a full Word editing integration; validate edit/draft APIs before exposing those modes. |
| P2 | Bridge answer to draft, chronology, issue list, and review table | Existing draft/workflow/review APIs plus provenance handoff | Next: start with one end-to-end flow and retain human-review gates. |
| P2 | Add collaborative review state, ownership, comments, and recoverable workflow steps | Existing tenant/matter authorization and persisted workflow/review contracts | Next: do not simulate collaboration in local-only UI state. |

## Current limits and acceptance gates

- No approved Indian legal source or production answer-model route has been verified
  for this workspace. The UI must continue to report this accurately; UI work does
  not make legal research operational.
- The ordinary Mike chat API still resolves from the saved chat model or the
  user's saved last-selected model. Removing the picker does not itself make that
  path use a Placedon harness router; the server-side harness contract and approved
  production provider must be implemented and verified before claiming that.
- The focused layout reuses the existing document viewer and assistant panel. It
  does not embed Microsoft Word or add a new document editing engine; draft/edit
  actions remain gated on the persisted revision and review APIs.
- Public-web access requires explicit per-question consent and a configured search
  connector. A search control must not imply that a query was actually executed.
- Matter selection must use authenticated backend identity and tenant/matter
  authorization. Never accept caller-supplied approval identity or use a shared
  service key for user actions.
- The current implementation remains on the existing Express API and Placedon
  research contracts. Do not add a second session system or create frontend-only
  substitutes for backend features.

## Research references

- Harvey, [Getting started with Harvey](https://help.harvey.ai/articles/getting-started-with-harvey) (updated 29 October 2026): Threads, sources/citations, Vault, workflows, History, and Library.
- Harvey, [FAQ](https://help.harvey.ai/articles/harvey-faq): multi-model task routing and citation-backed legal work.
- Legora, [Editor](https://legora.com/product/editor): move Assistant/Tabular Review output into cited working documents and export to Word.
- Legora, [Tabular Review](https://legora.com/product/tabular-review): document-to-table review with cell-level source reasoning and review controls.
- Legora, [Workflows](https://legora.com/product/workflows): connect research, drafting, review, and extraction into repeatable legal tasks.
- Legora, [Skills](https://legora.com/product/skills): use `@` context and `/` reusable skills.
- Legora, [Lists](https://legora.com/blog/introducing-lists): keep structured legal work with owners, status, collaboration, and source links.

These are vendor-published product descriptions, not independent performance
evidence. Use them to identify interaction patterns; validate Placedon's design
with Indian corporate-law and litigation users before treating a pattern as proven.
