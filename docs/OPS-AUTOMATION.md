# WEBORA — Autonomous Operations CLI & Visual Console (`scripts/ops/`)

This guide covers WEBORA's modular Phase 3–6 operational tooling in `scripts/ops/`. Every workflow runs **offline-first** against `D:\Development\Webora\marketing\`, enforces strict **`human_approved`** gates before any external outreach, comment, publish action, or commercial quote leaves your machine, and automatically synchronizes with Supabase (`public.webora_leads`, `public.webora_content_queue`, `public.webora_ops_logs`, `public.project_enquiries`) when credentials are supplied in `.env.local`.

---

## 1. Architecture & File Locations

| Path | Role |
| :--- | :--- |
| `scripts/ops/ops-core.mjs` (+ `.d.mts`) | Pure, deterministic library: RFC-4180 CSV parser/serializer, `normalizeDomain`, `analyzeHtmlSignals`, `scoreLead`, `deduplicateLeads`, `buildDailyBrief`, `scoreRedditPost`, `evaluatePublishReadiness`, `buildProposalDocuments`, and `buildOpsDashboardHtml`. |
| `scripts/ops/lead-auditor.mjs` | Website Lead Auditor & Scorer (`npm run ops:audit`). |
| `scripts/ops/daily-brief.mjs` | Daily Business Briefing & Visual Operations Console generator (`npm run ops:brief`). |
| `scripts/ops/reddit-scout.mjs` | Reddit Community & Pain-Point Scout (`npm run ops:reddit`). |
| `scripts/ops/social-publisher.mjs` | Dry-Run-First Social Publisher & Scheduler Gate (`npm run ops:publish`). |
| `scripts/ops/proposal-generator.mjs` | V3.3 Commercial Proposal & Scope Generator (`npm run ops:propose`). |
| `../marketing/crm/leads-crm.json` & `leads-crm.csv` | Local deduplicated CRM store written by `ops:audit`. |
| `../marketing/community/reddit-queue.json` & `REDDIT-REVIEW-YYYY-MM-DD.md` | Non-promotional, zero-link Reddit discussion queue (`human_approved = false`). |
| `../marketing/calendar/30-DAY-CONTENT-TRACKER.csv` | 30-day content & reel schedule read by `ops:brief` and `ops:publish`. |
| `../marketing/proposals/PROPOSAL-<slug>-YYYY-MM-DD.md` & `.html` | Founder-gated Markdown + printable V3.3 HTML commercial proposals. |
| `../marketing/reports/DAILY-BRIEF-YYYY-MM-DD.md` & `ops-audit-log.jsonl` | Executive daily operational report + publisher gate audit log. |
| `../marketing/dashboard/index.html` | Self-contained, zero-secret local Visual Operations Console styled in V3.3 Warm Ivory / Ink / Vermilion. |

---

## 2. Optional Environment Configuration (`.env.local`)

`.env.local` is Git-ignored (`.gitignore` excludes `.env.*`) and verified by `node scripts/check-release.mjs` so credentials are never committed or embedded into HTML artifacts.

Add only the integrations you want active in `D:\Development\Webora\repo\.env.local`:

```ini
VITE_FORMSPREE_FORM_ID=<your-formspree-form-id>
VITE_SITE_URL=https://webora.design

# Optional: Supabase CRM & Queue Sync
SUPABASE_URL=https://<your-project-ref>.supabase.co
SUPABASE_SERVICE_ROLE_KEY=<your-service-role-key>

# Optional: Meta Graph API (Instagram Reels / Carousels)
IG_USER_ID=<your-instagram-business-account-id>
META_GRAPH_ACCESS_TOKEN=<your-meta-graph-access-token>
PUBLIC_MEDIA_BASE_URL=https://<your-public-cdn-host>/reels

# Optional: YouTube Data API v3 (YouTube Shorts)
YOUTUBE_ACCESS_TOKEN=<your-youtube-oauth-access-token>
YOUTUBE_PRIVACY_STATUS=private
```

> **Security Rule:** Never add a `VITE_` prefix to server/CLI keys (`SUPABASE_SERVICE_ROLE_KEY`, `META_GRAPH_ACCESS_TOKEN`, `YOUTUBE_ACCESS_TOKEN`). When these keys are absent, all CLI scripts run cleanly in offline/local mode.

---

## 3. CLI Workflows

### A. Website Lead Auditor (`npm run ops:audit`)
```powershell
# Safe offline smoke test using reserved .example domains
npm run ops:audit

# Custom prospect CSV batch
npm run ops:audit -- --input "D:\Development\Webora\marketing\crm\prospects-dec2026.csv"
```
- Polite `8s` timeout, `1.5s` delay between public domains, `WeboraSiteAudit/1.0 (+https://webora.design)` User-Agent.
- Evaluates HTTPS, mobile viewport, SEO title/description, WhatsApp/form/booking CTAs, latency, and HTML byte weight.
- Scores leads (`0–100`), deduplicates by normalized domain without overwriting `pipeline_stage` or `human_approved`, and drafts a diagnostic outreach note referencing WEBORA's **60-minute live preview** offer (`human_approved = false`).

### B. Reddit Community & Pain-Point Scout (`npm run ops:reddit`)
```powershell
# Deterministic offline sample evaluation (zero external network traffic)
npm run ops:reddit -- --offline-sample

# Live public JSON scan across r/smallbusiness, r/Entrepreneur, r/IndianStartups, r/webdesign, r/ecommerce
npm run ops:reddit
```
- Uses `WeboraCommunityScout/1.0 (+https://webora.design)` with a `2s` delay between subreddits.
- Skips locked, removed, NSFW, low-intent, and `[For Hire]` vendor self-promotion threads.
- Drafts genuinely helpful, zero-link educational advice (`human_approved = false`) and writes `../marketing/community/reddit-queue.json` plus `REDDIT-REVIEW-YYYY-MM-DD.md`.

### C. Social Publisher & Scheduler Gate (`npm run ops:publish`)
```powershell
# Safe dry-run check for a specific date (default mode is ALWAYS --dry-run)
npm run ops:publish -- --date 2026-12-16

# Dry-run check across all 30 calendar days
npm run ops:publish -- --all

# Live publish execution (ONLY succeeds for rows that pass every human-approval & asset gate)
npm run ops:publish -- --date 2026-12-16 --execute
```
- Evaluates `30-DAY-CONTENT-TRACKER.csv` (and fetches `public.webora_content_queue` rows when Supabase is configured).
- Blocks execution unless **all four** conditions pass:
  1. `Approved_By_Human === "TRUE"`
  2. `Status` is `APPROVED` or `SCHEDULED`
  3. Local media file exists on disk at `Asset_Path`
  4. Platform API credentials (`IG_USER_ID` + `META_GRAPH_ACCESS_TOKEN` or `YOUTUBE_ACCESS_TOKEN`) are configured
- Appends every gate evaluation to `../marketing/reports/ops-audit-log.jsonl` (and `public.webora_ops_logs` when Supabase is active).

### D. Commercial Proposal & Scope Generator (`npm run ops:propose`)
```powershell
# Generate sample V3.3 Markdown + printable HTML proposal
npm run ops:propose -- --sample

# Generate tailored proposal directly from a CRM lead domain
npm run ops:propose -- --lead-domain studiovana.example --tier "Business Growth"
```
- Supports WEBORA's 4 commercial tiers:
  - **Launchpad** (`₹14,999 – ₹24,999`)
  - **Business Growth** (`₹35,000 – ₹65,000`)
  - **E-Commerce / Custom** (`₹75,000+`)
  - **Memory Gifts** (`₹999 – ₹4,999`)
- Writes `PROPOSAL-<slug>-YYYY-MM-DD.md` and print-ready `PROPOSAL-<slug>-YYYY-MM-DD.html` inside `../marketing/proposals/`, prominently stamped **`DRAFT — REQUIRES FOUNDER APPROVAL BEFORE SENDING`** with WEBORA's 60-minute preview workflow and 50/50 milestone terms.

### E. Daily Briefing & Visual Operations Console (`npm run ops:brief`)
```powershell
npm run ops:brief
npm run ops:brief -- --date 2026-12-16
```
- Writes `../marketing/reports/DAILY-BRIEF-YYYY-MM-DD.md`.
- Renders `../marketing/dashboard/index.html` — a self-contained local browser dashboard styled in WEBORA's V3.3 `#efebe3` ivory / `#14130f` ink / `#b3321a` vermilion palette summarizing pending human approvals, CRM leads + outreach drafts, Reddit community drafts, proposal count, and the 30-day content calendar (zero secrets embedded).

---

## 4. Multi-Layer Human-Approval Safety Architecture

1. **CLI Layer:** `lead-auditor.mjs` and `reddit-scout.mjs` initialize all drafts with `human_approved = false`. `social-publisher.mjs` defaults to `--dry-run` and hard-blocks any row where `Approved_By_Human !== "TRUE"`. `proposal-generator.mjs` stamps every document `DRAFT — REQUIRES FOUNDER APPROVAL BEFORE SENDING`.
2. **Database Layer (`20261215193000_webora_crm_and_ops.sql`):** Postgres `CHECK` constraints (`webora_leads_outbound_approval_gate` and `webora_content_publish_approval_gate`) reject unapproved outbound stage transitions or publish statuses even at the SQL level.
