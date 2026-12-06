# Buildwise — AI Civil Engineering Toolkit

**Status**: Approved
**Created**: 2026-12-06
**Mode**: SPA + API
**Approved update**: 2026-12-06 — FastAPI + Gemini AI scope, new subscription tiers, and phased rollout.

## 1. Project Overview

Create a public, responsive civil-engineering web application for civil engineering students, site engineers, civil contractors, structural engineers, quantity surveyors, and small construction companies. It provides practical quantity and cost estimates, BBS and BOQ preparation, AI civil-engineering assistance, AI extraction of visible drawing information, and calibrated PDF measurement. Results are estimates for planning and checking; they are not a substitute for project-specific engineering review, applicable codes, or verified supplier quotations.

The public MVP includes:

- Steel/rebar weight calculator.
- Concrete quantity calculator.
- Brick quantity estimator.
- Plastering material estimator.
- Painting quantity estimator.
- Bar Bending Schedule (BBS) preparation.
- BOQ quantity schedule generation.
- Building cost estimator.
- PDF drawing viewer with calibrated measurement.
- AI Drawing Analyzer for legible drawing dimensions and quantity take-off inputs.
- AI Civil Assistant for general civil-engineering questions.

The proposed plans are Free (₹0), Starter (₹99/month), Professional (₹299/month), and Business (₹799/month). Subscription checkout and plan entitlements are deferred to Phase 5; these prices are illustrative and are not active checkout offers in the current release. AI requests require sign-in and have a configurable server-enforced daily quota to control provider cost.

## 2. Requirements & Scope

### 2.1 Target users and outcomes

Users need quick, understandable quantity estimates on desktop and mobile, consistent units and visible assumptions, useful construction cost breakdowns, reusable project records, and practical drawing measurements. Use Indian currency (INR) and metric units by default, while allowing common alternate dimensions and explicit unit conversion.

### 2.2 MVP boundaries

- Make the six basic quantity/cost calculators usable without sign-in where practical. The free tier has a server-enforced, configurable usage allowance and ad placements that do not obstruct calculation or results.
- Use Supabase sign-in for project history and AI API access. Preserve existing entitlement checks for currently premium-gated features until Phase 5 defines and activates the new tier benefits.
- Provide BBS creation and editing for premium users, including bar marks, member/shape, dimensions, quantity, calculated cutting length, unit weight, and total weight.
- Provide in-browser PDF viewing and measurement locally. The separate AI analyzer explicitly uploads a selected PDF to the configured API and Gemini; explain that data flow before upload.
- Provide printable and PDF/Excel report output with assumptions, units, inputs, calculation date, and estimate disclaimer.
- AI drawing interpretation is limited to visible information and is advisory. Exclude professional structural design, code-compliance certification, safety approval, supplier price feeds, live production payment capture, and guarantees of quantities or costs.

### 2.3 Acceptance outcomes

- Each calculator explains required inputs, units, formula/assumptions, outputs, and rounding; invalid or missing values are surfaced accessibly.
- A user can move between calculator, results, account, upgrade, project history, and PDF viewer at mobile and desktop widths without horizontal page scrolling.
- Free usage limits and premium entitlements are enforced by trusted server-side logic, not only hidden or disabled frontend controls.
- Sandbox payments cannot accidentally grant a live entitlement; only verified server-side provider events can change payment state.
- Drawing measurement is visibly uncalibrated until a known dimension is set, and results communicate the calibration scale and units.
- AI never makes structural safety decisions. AI responses and drawing extraction must be clearly labeled unverified and require qualified engineer verification.

## 3. Architecture & Technology

### 3.1 Selected architecture

Use the existing static HTML/CSS/JavaScript single-page application with a FastAPI backend. Supabase provides PostgreSQL, authentication and Row Level Security (RLS); FastAPI verifies Supabase sessions, enforces AI request quotas, and calls Gemini using a server-only API key. The frontend may be hosted on GitHub Pages or Vercel, and the API on Render or Vercel.

| Service | Technology | Responsibility |
|---|---|---|
| Frontend | HTML, CSS, JavaScript | Responsive calculators, BBS/BOQ, reports, PDF measurement, accounts and AI screens |
| Application API | Python FastAPI | Supabase token validation, AI quotas, Gemini assistant and PDF drawing analysis |
| Data and identity | Supabase Auth + PostgreSQL with RLS | User identity, plans/entitlements, project history, saved calculations and BBS records |
| Generative AI | Google Gemini API | Civil assistant responses and advisory extraction of visible drawing information |
| Hosting | GitHub Pages or Vercel; Render or Vercel for FastAPI | Keep frontend API URL, CORS origins, CSP, and secrets environment-specific |

Keep deterministic calculator logic in the browser. The backend authoritatively validates Supabase access tokens and consumes daily AI quota before calling Gemini. Never put Supabase service-role credentials or Gemini API keys in the static bundle.

### 3.2 Main flows

1. A visitor opens a calculator, enters dimensions and assumptions, and receives a result with its formula and limitations. The API checks/records free-tier usage when required; the limit is configurable and should be communicated before a calculation is blocked.
2. A signed-in premium user saves a calculation or project. The API validates ownership and entitlement; Postgres RLS restricts records to their owner.
3. Signed-in users can ask the AI assistant or upload a PDF to the drawing analyzer. FastAPI verifies their session and consumes the shared daily AI quota before sending the prompt or PDF to Gemini. The response is unverified and includes a mandatory engineering disclaimer.
4. A PDF is loaded locally in the viewer. Measurement requires an explicit calibration line with a known real-world dimension; measurements remain associated with the local session unless the user elects to save them.
5. A premium export is generated from validated project/calculation data, and is delivered to the owner. Any stored export is private, access-controlled, and has a retention/deletion policy.

### 3.3 Deployment and environments

Use separate development/test and production Supabase projects, environment-specific frontend/API URLs, strict CORS and CSP origins, and managed secrets on Render or Vercel. Treat the Supabase anon key as public and secure data with RLS and server authorization. Set Gemini provider budgets and quotas. Keep service-role and Gemini secrets out of the frontend, repository, and build logs.

### 3.4 Azure position and future option

Azure is not required for the requested MVP and must not displace the selected frontend/API hosting and Supabase stack. The deployment remains portable: the static frontend can be hosted on Azure Static Web Apps or Azure Storage static website with a CDN, while FastAPI can run on Azure App Service or Container Apps if explicitly approved later. Do not provision Azure resources, add Azure credentials, or assume Azure costs in this plan.

## 4. Data Model & Business Rules

### 4.1 Core entities

| Entity | Important fields and relationships |
|---|---|
| `profiles` | `user_id` (Auth FK), display name, locale/unit preference, created/updated timestamps |
| `plans` | Stable plan key (`free`, `starter`, `professional`, `business`), INR price in paise, billing interval, active/sandbox flags, feature limits; migrate legacy plan keys during Phase 5 |
| `payment_orders` | Owner, provider, provider order/payment IDs, plan, amount/currency, environment, state, timestamps, verification reference |
| `payment_events` | Provider event ID, event type, order/payment reference, verification status, received/processed timestamps; unique provider event ID for idempotency |
| `entitlements` | Owner, plan, status, starts/expiry, source payment/order, feature flags or plan reference |
| `usage_events` | Owner or anonymous-safe session identifier, calculator/action, timestamp, outcome; aggregate by the configured quota window |
| `projects` | Owner, name, optional location/notes, timestamps, archive/delete state |
| `calculations` | Owner, optional project, calculator type/version, inputs, normalized result, assumptions, units, timestamp |
| `bbs_schedules` | Owner, optional project, title, selected standard/rule-set version, units, timestamps |
| `bbs_items` | Schedule FK, bar mark, member/shape, quantity, dimensions, calculated cutting length and weight, editable assumptions |
| `saved_files` | Owner, optional project/calculation, private storage object key, file type/size/checksum, creation and expiry/deletion timestamps |
| `drawing_sessions` | Optional owner/project, drawing metadata and calibration parameters; never store the PDF itself unless explicitly saved |

Use UUID primary keys, UTC timestamps, foreign keys, constrained state values, and indexes for owner/project/time lookups. Store structured calculator inputs/results as versioned JSON where calculator shapes differ, while keeping ownership, relationships, and searchable metadata in typed columns. Validate and size-limit JSON at the API boundary. Do not store card data.

### 4.2 Authorization and retention

Enable RLS on every user-owned table. Policies must bind reads, inserts, updates, and deletes to the authenticated owner; API/service credentials are server-only and narrowly scoped. Users may only attach child rows and files to projects they own. Payment-event ingestion is server-only. Public plan/feature metadata may be read-only. Define deletion behavior for account, project, calculation, and file records, including storage object cleanup; retain only payment/audit records required for business and legal purposes.

### 4.3 Calculator behavior and assumptions

Implement a shared unit-conversion layer with validated finite positive inputs, consistent base units, explicit output units, sensible precision, and documented rounding. Keep formulas and rule sets versioned so historical results remain interpretable.

- **Steel/rebar weight:** For a round bar, nominal mass may use `d² / 162 kg/m` (diameter in mm) as a stated approximation, or a documented density-based formula. Support diameter and length inputs, bar quantity, and total mass; clearly label theoretical weight and the selected rule.
- **Concrete quantity:** Calculate common slab, beam, column, and footing volumes from dimensions; support direct dimensions/volume, count, optional waste allowance, and unit conversion. Report net geometric volume and adjusted order estimate separately. Mix proportions are not a structural design recommendation.
- **Brick quantity:** Estimate wall volume/area and openings, then divide by the selected brick's nominal dimensions including mortar joint allowance. Make brick size, joint thickness, wall thickness, and waste assumption editable; show count and optional mortar estimate with its mix/dry-volume assumptions.
- **Plastering material:** Use area × thickness for wet volume and an explicit dry-volume factor and cement:sand ratio for material estimates. Show area, thickness, factor, ratio, and resulting cement/sand quantities; do not imply a universal mix.
- **Painting:** Use net paintable area, deduct entered openings where appropriate, selected coverage per coat, coats, and waste allowance. Report coverage source as user-entered/default assumption and output litres separately by coat/total.
- **BBS:** Support editable bar marks, shapes, quantity, diameter and dimensions. Compute cutting length from the selected, versioned bend/hook allowance rule set; let users review/edit rule assumptions. Calculate theoretical unit and total weight from diameter and length. Display rule-set/standard selection and do not claim code compliance without domain validation.
- **Building cost:** Sum quantity × user-entered unit rate by work item, with optional taxes/contingency/waste as separately itemized percentages or amounts. Rates are user-supplied and location/date-specific; show timestamp and disclaimers; no unverified “market rate” promises.
- **PDF drawing measurement:** Render pages locally; allow pan/zoom and line/area measurement after calibration against a user-specified known length. Save calibration per page/session, display units and calibration state, and make clear that scan distortion, raster resolution, and drawing scale affect accuracy. AI extraction is limited to visible information and must not infer structural design or safety.

## 5. Authentication, Monetization & Security

### 5.1 Authentication and tiers

Use Supabase Auth for email-based sign-in (password or one-time link, with verified email and recovery). Keep basic calculator access low-friction; require sign-in for AI features, saved history, and cloud-backed actions. Use short-lived sessions and secure sign-out/account deletion flows.

Proposed plan prices are Free ₹0, Starter ₹99/month, Professional ₹299/month, and Business ₹799/month. These prices and tier benefits are not active until Phase 5. Keep plan identifiers and amounts server-controlled. AI endpoints require a valid Supabase access token and enforce a configurable shared per-user daily allowance (initial setting: five assistant/analyzer requests per UTC day) through a service-role-only Postgres RPC. Return clear quota status and reset time.

### 5.2 Advertising and payment behavior

Ads are limited to free-tier screens and must not obscure inputs, results, controls, or accessible reading order. Make ad integration configurable and consent-aware; provide a no-ad premium experience. Never expose personal project/drawing data to ad providers. Avoid loading third-party ads until applicable consent/privacy behavior is implemented.

Subscription checkout is deferred to Phase 5. Until tier entitlements are mapped to the Free/Starter/Professional/Business plans, display prices as proposals and do not accept payment. When implemented, use Razorpay sandbox first, verify payment signatures and webhooks server-side, make event processing idempotent, and activate entitlements only from verified state transitions.

### 5.3 Security and privacy controls

- Enforce least privilege, RLS, server-side entitlement/quota checks, input validation, and ownership checks on every API operation.
- Protect payment webhooks with signature verification, replay/idempotency controls, and audit events; rate-limit sensitive endpoints and authentication attempts.
- Restrict CORS to intended origins; use HTTPS; avoid unsafe HTML rendering; apply a restrictive Content Security Policy compatible with GitHub Pages and approved integrations.
- Validate uploaded/saved file type, size, and ownership; use private buckets and short-lived signed URLs. Prefer local PDF processing and do not transmit drawings by default.
- For the AI analyzer, disclose that the selected PDF is sent to the configured API and Gemini; cap upload size, treat PDF text as untrusted input, and do not retain the upload after the request.
- Treat Gemini output as untrusted text, render it as text rather than HTML, never expose provider credentials, and require qualified engineer verification for all extracted dimensions and estimates.
- Keep secrets out of client code, logs, analytics, and repository history. Minimize personal data, define retention and deletion, publish privacy/terms disclosures, and obtain consent where required for advertising/analytics.
- Treat calculator results, measurements, and cost estimates as user-provided project data; provide export/delete controls and a clear engineering-estimate disclaimer.

## 6. Design System & UI

**Component Library**: Existing semantic HTML controls with project CSS
**Visual direction**: Professional engineering-focused blue palette, crisp neutral surfaces, strong contrast, restrained accent colors for status and warnings.
**Typography**: Clear sans-serif hierarchy with tabular numerals for dimensions, quantities, rates, and results.
**Layout**: Responsive application shell with navigation to calculators, BBS, BOQ/cost, AI assistant, AI drawing analyzer, PDF viewer, projects/history, and account/plans. Use focused input forms, prominent results, assumptions/formula disclosures, and contextual actions.
**Interaction**: Group inputs by dimensions/material/assumptions; show units beside fields; provide sensible editable defaults only when labeled as assumptions. Support reset, validation, result copy/print, and premium-gated actions with clear explanations. Avoid ad placement near primary actions or results.
**Responsive behavior**: Mobile-first single-column forms and result cards; larger screens may use input/result columns and persistent navigation. PDF controls remain reachable on touch devices; measurement tools offer accessible alternatives for numeric input and result review.
**Accessibility**: Target WCAG 2.2 AA. Use semantic landmarks and headings, keyboard-operable controls, visible focus, sufficient contrast, programmatic labels/errors, non-color status cues, reduced-motion support, accessible dialogs/menus, and screen-reader announcements for calculation completion and validation. Tables and chart-like summaries need text equivalents.
**Design states**: Define empty, loading, invalid, calculation result, offline/error, free-limit reached, signed-out, premium, payment pending/failed, and drawing uncalibrated/calibrated states. Use engineering-specific icons only with text labels.

## 7. User Experience & Application Flows

1. **Discover and calculate:** Landing/dashboard presents the eight tools, concise descriptions, units and free-tier status. A calculator guides inputs, validates inline, presents result and formula assumptions, and offers reset/print or premium save/export.
2. **Register and upgrade:** Account and plan pages explain features and INR prices. Sign-in returns the user to the original action. Prices remain proposals and checkout stays disabled until Phase 5 maps the new tiers.
3. **Project history:** Signed-in Premium users create/select a project, save calculations/BBS, filter history, reopen a record, export, and delete records.
4. **BBS:** Create schedule, select units/rules, add/edit rows, see cutting length/weight totals, validate incomplete rows, save to a project, then export to PDF/Excel when entitled.
5. **Drawing measurement:** Open local PDF, select page, calibrate from a known dimension, measure line/area, review units and scale, and optionally save measurement metadata. Always indicate when calibration is absent.
6. **Quota and ads:** Show quota before/after use, avoid interrupting an active calculation with an ad, and explain upgrade choices at a natural boundary.
7. **AI assistant:** Require sign-in, show the remaining daily allowance or limit state, present a text-only answer and persistent engineer-verification disclaimer.
8. **AI drawing analysis:** Explain upload and provider processing, accept PDF only within the configured size limit, show progress/errors, and present extracted facts separately from uncertain interpretations.

## 8. Testing & Quality Plan

- **Unit tests:** Unit conversion, calculator formulas, input bounds, rounding, assumption/version handling, BBS bend-rule calculations, and payment/entitlement state transitions. Include known examples reviewed by civil-engineering domain reviewers.
- **Property/boundary tests:** Reject NaN/infinite/negative dimensions as appropriate; verify monotonic outcomes (e.g. larger dimensions do not reduce volume) and consistent unit conversions.
- **Component/accessibility tests:** Validation, keyboard-only navigation, focus management, screen-reader labels/announcements, dialogs, mobile layouts, loading/error/limit states, contrast checks, and reduced motion.
- **Integration tests:** Supabase Auth, RLS ownership isolation, CRUD/project relationships, quota enforcement, premium feature gating, private storage policies, and Edge Function authorization.
- **AI API tests:** Supabase token rejection, quota exhaustion/fail-closed behavior, Gemini failures, prompt size bounds, PDF MIME/signature/size validation, output disclaimer, and safe text rendering.
- **Payment tests:** Razorpay sandbox flows and mocked signed webhooks; invalid signatures, duplicates, replay, retries, delayed events, cancellations, expiry, refund/revocation, and environment separation.
- **End-to-end tests:** Core free calculation flows; sign-in; premium upgrade sandbox; BBS and exports; history; drawing load/calibration/measurement; responsive viewport coverage.
- **PDF/export validation:** Test representative PDF sizes/page counts, local-file handling, measurement calibration behavior, output report content/units, and Excel values/formulas.
- **Quality gates:** TypeScript strict checks, lint, unit/integration suites, accessibility smoke checks, production build, dependency review, and manual domain review before release. CI must never require production payment credentials.

## 9. Delivery Phases & Release Criteria

### Phase 1 — Basic civil calculators

Deliver steel, concrete, brick, plaster, painting, BOQ/cost, BBS, and report workflows with clear assumptions and engineering limitations.

### Phase 2 — Accounts and projects

Configure Supabase sign-in, project history, ownership/RLS, and account lifecycle.

### Phase 3 — AI Civil Assistant

Deploy FastAPI with Supabase token validation, Gemini integration, daily usage quota, provider budgets, safe text output, and a persistent engineer-verification disclaimer.

### Phase 4 — Drawing upload and AI analysis

Add PDF upload with explicit data-processing disclosure, file-size/type validation, Gemini extraction, uncertainty reporting, and engineer verification.

### Phase 5 — Subscription and payment integration

Define feature entitlements for Free, Starter, Professional, and Business; then implement and test Razorpay sandbox orders and webhooks before any production payment release.

### Phase 6 — Public launch

Complete domain, accessibility, privacy, security, provider-cost, operational, and deployment reviews. Launch only after engineering review of outputs and clear AI/file-processing disclosures.

### Release gates

- All calculations present formulas, units, assumptions, validation, and estimate limitations; domain reviewers approve published rule sets.
- RLS and server-side authorization tests demonstrate cross-user isolation; payment verification and idempotency tests pass.
- No production secrets are shipped in frontend assets; production payment mode remains disabled until explicitly approved.
- Core mobile and keyboard/screen-reader workflows pass; no critical accessibility or security issues remain.
- GitHub Pages deployment, Supabase migrations, backup/recovery expectations, monitoring, privacy disclosures, and user-data deletion are documented and verified.
