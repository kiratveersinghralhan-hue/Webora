# WEBORA — Autonomous Operations CLI & Visual Console (`scripts/ops/`)

This guide covers WEBORA's modular Phase 3–7 operational tooling in `scripts/ops/`. Every workflow runs **offline-first** against `D:\Development\Webora\marketing\`, enforces strict **`human_approved`** gates before any external outreach, comment, publish action, commercial quote, or invoice leaves your machine, and automatically synchronizes with Supabase (`public.webora_leads`, `public.webora_content_queue`, `public.webora_ops_logs`, `public.project_enquiries`) when credentials are supplied in `.env.local`.

---

## 1. Architecture & File Locations

| Path | Role |
| :--- | :--- |
| `scripts/ops/ops-core.mjs` (+ `.d.mts`) | Pure, deterministic library: RFC-4180 CSV parser/serializer, `normalizeDomain`, `analyzeHtmlSignals`, `scoreLead`, `deduplicateLeads`, `buildDailyBrief`, `scoreRedditPost`, `evaluatePublishReadiness`, `buildProposalDocuments`, `buildOpsDashboardHtml`, `buildOnboardingDocuments`, and `buildEveningDigest`. |
| `scripts/ops/lead-auditor.mjs` | Website Lead Auditor & Scorer (`npm run ops:audit`). |
| `scripts/ops/daily-brief.mjs` | Daily Business Briefing & Visual Operations Console generator (`npm run ops:brief`). |
| `scripts/ops/reddit-scout.mjs` | Reddit Community & Pain-Point Scout (`npm run ops:reddit`). |
| `scripts/ops/social-publisher.mjs` | Dry-Run-First Social Publisher & Scheduler Gate (`npm run ops:publish`). |
| `scripts/ops/proposal-generator.mjs` | V3.3 Commercial Proposal & Scope Generator (`npm run ops:propose`). |
| `scripts/ops/onboarding-generator.mjs` | V3.3 Client Onboarding Checklist & INR/USD Invoice Draft Generator (`npm run ops:onboard`). |
| `scripts/ops/daily-routine.mjs` | Unified Morning / Day / Evening Daily Routine Orchestrator (`npm run ops:routine`). |
| `scripts/ops/install-schedule.ps1` | Opt-in Windows Task Scheduler installer/uninstaller (never executed automatically). |
| `.env.local.example` | Zero-secret local environment reference template for `.env.local`. |
| `../marketing/crm/leads-crm.json` & `leads-crm.csv` | Local deduplicated CRM store written by `ops:audit`. |
| `../marketing/community/reddit-queue.json` & `REDDIT-REVIEW-YYYY-MM-DD.md` | Non-promotional, zero-link Reddit discussion queue (`human_approved = false`). |
| `../marketing/calendar/30-DAY-CONTENT-TRACKER.csv` | 30-day content & reel schedule read by `ops:brief`, `ops:publish`, and `ops:routine`. |
| `../marketing/proposals/PROPOSAL-<slug>-YYYY-MM-DD.md` & `.html` | Founder-gated Markdown + printable V3.3 HTML commercial proposals. |
| `../marketing/onboarding/ONBOARDING-<slug>-YYYY-MM-DD.md` & `.html` | Founder-gated kickoff checklist, timeline & itemized INR/USD invoice draft. |
| `../marketing/reports/DAILY-BRIEF-YYYY-MM-DD.md` & `EVENING-DIGEST-YYYY-MM-DD.md` | Executive Morning/Day briefing + Evening Performance & Pipeline Digest. |
| `../marketing/reports/ops-audit-log.jsonl` | Publisher gate audit log. |
| `../marketing/dashboard/index.html` | Self-contained, zero-secret local Visual Operations Console styled in V3.3 Warm Ivory / Ink / Vermilion. |

---

## 2. Optional Environment Configuration (`.env.local.example` -> `.env.local`)

Copy `.env.local.example` to `.env.local` inside `D:\Development\Webora\repo\`. `.env.local` is strictly Git-ignored (`.gitignore` excludes `.env.*`) and verified by `node scripts/check-release.mjs` so credentials are never committed or embedded into HTML artifacts.

Documented keys in `.env.local.example`:

```ini
VITE_FORMSPREE_FORM_ID=

# Optional: Supabase Central CRM & Storage (Carousel JPEGs)
SUPABASE_URL=
SUPABASE_SERVICE_ROLE_KEY=
SUPABASE_MEDIA_BUCKET=webora-media

# Optional: Meta Graph API (Instagram Reels / Carousels & Facebook Reels)
META_GRAPH_VERSION=v26.0
META_PAGE_ID=
META_PAGE_ACCESS_TOKEN=
META_IG_USER_ID=

# Optional: YouTube Data API v3 (YouTube Shorts Drafts / Scheduled Uploads)
YOUTUBE_CLIENT_ID=
YOUTUBE_CLIENT_SECRET=
YOUTUBE_REFRESH_TOKEN=
```

> **Security Rule:** Never add a `VITE_` prefix to server/CLI keys (`SUPABASE_SERVICE_ROLE_KEY`, `META_PAGE_ACCESS_TOKEN`, `YOUTUBE_CLIENT_SECRET`, `YOUTUBE_REFRESH_TOKEN`). When these keys are absent, all CLI scripts run cleanly in offline/local mode.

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

### C. Social Publisher & Live Multi-Platform Autopilot (`npm run ops:publish`)
```powershell
# Safe dry-run check across all platforms (default mode is ALWAYS --dry-run)
npm run ops:publish -- --date 2026-12-21 --platform all --auto-audio --trial --yt-privacy private

# Dry-run check across all 30 calendar days
npm run ops:publish -- --all

# Live publish (ONLY posts rows with Approved_By_Human = TRUE)
npm run ops:publish -- --date 2026-12-21 --platform instagram --live --auto-audio --trial
npm run ops:publish -- --date 2026-12-21 --platform youtube --live --yt-privacy private --publish-at 2026-12-22T12:30:00Z
```
- **Instagram Reels (`META_GRAPH_VERSION`, default `v26.0`):** Direct resumable binary upload (`upload_type=resumable` → `rupload.facebook.com/ig-api-upload/`) with `content_publishing_limit` quota check, container polling (`FINISHED`, max 120s), optional `--auto-audio` (`GET /ig_audio`, graceful fallback to baked audio), and optional `--trial` (`trial_params`).
- **Instagram Carousels:** Auto-converts `slide-*.png` → optimized `.jpg` (via `resolveFfmpegPath()` or Playwright fallback), uploads to public Supabase Storage (`SUPABASE_MEDIA_BUCKET`, default `webora-media`), and publishes `media_type=CAROUSEL`.
- **Facebook Page Reels:** `POST /{META_PAGE_ID}/video_reels` (`start` → `rupload.facebook.com/video-upload/` → `finish`).
- **YouTube Shorts:** OAuth refresh-token resumable upload auto-appending `#Shorts`, defaulting to `--yt-privacy private` (safe Studio draft) or scheduled via `--publish-at <ISO8601>` (automatically enforces `private`).
- **Background Audio Baking:** Run `npm run ops:media -- --music path\to\track.mp3` to mix royalty-free audio (`-af volume=0.22`, `-shortest`, AAC `128k`) into `reel-01-60min-preview.mp4`.
- **1-Time Auth Setup:** Generate a long-lived Meta Page token (permissions: `instagram_basic`, `instagram_content_publish`, `pages_show_list`, `pages_read_engagement`) and a Google OAuth refresh token (`youtube.upload` scope) and place them inside ignored `.env.local` (never commit!).
- **Calendar Write-Back:** Live publishes update `Status=PUBLISHED` + `Published_URL` in `30-DAY-CONTENT-TRACKER.csv` and log sanitized entries to `ops-audit-log.jsonl` (zero tokens logged).

### D. Commercial Proposal & Scope Generator (`npm run ops:propose`)
```powershell
# Generate sample V3.3 Markdown + printable HTML proposal
npm run ops:propose -- --sample

# Generate tailored proposal directly from a CRM lead domain
npm run ops:propose -- --lead-domain studiovana.example --tier "Business Growth"
```
- Supports WEBORA's 4 commercial tiers: **Launchpad** (`₹14,999 – ₹24,999`), **Business Growth** (`₹35,000 – ₹65,000`), **E-Commerce / Custom** (`₹75,000+`), and **Memory Gifts** (`₹999 – ₹4,999`).
- Writes `PROPOSAL-<slug>-YYYY-MM-DD.md` and print-ready `PROPOSAL-<slug>-YYYY-MM-DD.html` inside `../marketing/proposals/`, prominently stamped **`DRAFT — REQUIRES FOUNDER APPROVAL BEFORE SENDING`**.

### E. Client Onboarding & Invoice Draft Generator (`npm run ops:onboard`)
```powershell
# Generate sample kickoff pack + INR 50/50 invoice draft
npm run ops:onboard -- --sample --date 2026-12-20

# Generate tailored onboarding & USD invoice draft from a won CRM lead
npm run ops:onboard -- --lead-domain studiovana.example --tier "Business Growth" --amount 950 --currency USD --advance 50
```
- Outputs `ONBOARDING-<slug>-YYYY-MM-DD.md` and printable V3.3 `ONBOARDING-<slug>-YYYY-MM-DD.html` inside `../marketing/onboarding/`.
- Includes kickoff asset checklist (logo, domain/DNS, brand references, copy inputs, lead routing), 60-minute preview & delivery timeline, and itemized advance/completion milestone invoice breakdown stamped **`DRAFT — REQUIRES FOUNDER APPROVAL BEFORE SENDING`**.

### F. Daily Briefing & Visual Operations Console (`npm run ops:brief`)
```powershell
npm run ops:brief
npm run ops:brief -- --date 2026-12-20
```
- Writes `../marketing/reports/DAILY-BRIEF-YYYY-MM-DD.md`.
- Renders `../marketing/dashboard/index.html` — a self-contained local browser dashboard styled in WEBORA's V3.3 `#efebe3` ivory / `#14130f` ink / `#b3321a` vermilion palette (zero secrets embedded).

### G. Unified Daily Routine Orchestrator (`npm run ops:routine`)
```powershell
# Morning routine: Reddit scout + daily brief + visual dashboard
npm run ops:routine -- --mode morning --offline-sample --date 2026-12-20

# Day routine: Lead auditor + dry-run publisher check + daily brief + visual dashboard
npm run ops:routine -- --mode day --offline-sample --date 2026-12-20

# Evening routine: Daily brief + visual dashboard + Evening Performance & Pipeline Digest
npm run ops:routine -- --mode evening --offline-sample --date 2026-12-20
```
- Modes: `morning` (default), `day`, and `evening`.
- Passing `--offline-sample` skips live network traffic for deterministic verification.
- Evening mode additionally writes `../marketing/reports/EVENING-DIGEST-YYYY-MM-DD.md` summarizing today's execution, pipeline/approval delta, tomorrow's scheduled content, and pending founder decisions.

---

## 4. Opt-In Windows Task Scheduler (`scripts/ops/install-schedule.ps1`)

The scheduler script is **opt-in** and never run automatically during builds or setup. When ready to automate local daily briefing generation under your Windows account:

```powershell
# Install WeboraMorningRoutine (09:00 daily) and WeboraEveningRoutine (20:30 daily)
powershell -ExecutionPolicy Bypass -File .\scripts\ops\install-schedule.ps1

# Remove both scheduled tasks
powershell -ExecutionPolicy Bypass -File .\scripts\ops\install-schedule.ps1 -Uninstall
```

Both scheduled tasks run `npm run ops:routine` in read/draft mode only—zero outbound messages, comments, or social posts are ever sent automatically.

---

## 5. Multi-Layer Human-Approval Safety Architecture

1. **CLI Layer:** `lead-auditor.mjs` and `reddit-scout.mjs` initialize all drafts with `human_approved = false`. `social-publisher.mjs` defaults to `--dry-run` and hard-blocks any row where `Approved_By_Human !== "TRUE"`. `proposal-generator.mjs` and `onboarding-generator.mjs` stamp every document `DRAFT — REQUIRES FOUNDER APPROVAL BEFORE SENDING`.
2. **Database Layer (`20261215193000_webora_crm_and_ops.sql`):** Postgres `CHECK` constraints (`webora_leads_outbound_approval_gate` and `webora_content_publish_approval_gate`) reject unapproved outbound stage transitions or publish statuses even at the SQL level.
