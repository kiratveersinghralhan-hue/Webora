# WEBORA — Autonomous Operations CLI (`ops:audit` & `ops:brief`)

This guide covers WEBORA's modular Phase 3/4 operational tooling in `scripts/ops/`. Both tools run **offline-first** against `D:\Development\Webora\marketing\` and automatically synchronize with Supabase (`public.webora_leads`, `public.webora_ops_logs`, `public.project_enquiries`) when credentials are supplied in `.env.local`.

---

## 1. Architecture & File Locations

| Path | Role |
| :--- | :--- |
| `scripts/ops/ops-core.mjs` (+ `.d.mts`) | Pure, deterministic library: RFC-4180 CSV parser/serializer, `normalizeDomain`, `analyzeHtmlSignals`, `scoreLead`, `deduplicateLeads`, and `buildDailyBrief`. |
| `scripts/ops/lead-auditor.mjs` | CLI Website Lead Auditor & Scorer (`npm run ops:audit`). |
| `scripts/ops/daily-brief.mjs` | CLI Daily Business Briefing & Content Queue Engine (`npm run ops:brief`). |
| `../marketing/crm/prospect-input-sample.csv` | Safe `EXAMPLE_DO_NOT_SEND` sample input (`business_name,website_url,industry,location,public_contact,social_profile`). |
| `../marketing/crm/leads-crm.json` & `leads-crm.csv` | Local deduplicated CRM store written by `ops:audit`. |
| `../marketing/calendar/30-DAY-CONTENT-TRACKER.csv` | 30-day content & reel schedule read by `ops:brief`. |
| `../marketing/reports/DAILY-BRIEF-YYYY-MM-DD.md` | Generated Morning/Evening executive operational report. |

---

## 2. Optional Supabase Sync Configuration (`.env.local`)

`.env.local` is Git-ignored (`.gitignore` excludes `.env.*`) and verified by `node scripts/check-release.mjs` so credentials are never committed.

To enable automatic Supabase upsert and enquiry fetching alongside local JSON/CSV persistence, add these keys to `D:\Development\Webora\repo\.env.local`:

```ini
VITE_FORMSPREE_FORM_ID=<your-formspree-form-id>
VITE_SITE_URL=https://webora.design
SUPABASE_URL=https://<your-project-ref>.supabase.co
SUPABASE_SERVICE_ROLE_KEY=<your-service-role-key>
```

> **Security Rule:** `SUPABASE_SERVICE_ROLE_KEY` must **never** carry a `VITE_` prefix (Vite embeds `VITE_*` variables into client browser bundles). Only Node CLI scripts in `scripts/ops/` and server-side workers read `SUPABASE_SERVICE_ROLE_KEY`.

When `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are absent, both CLIs operate in `LOCAL_CRM_ONLY` mode without failing.

---

## 3. Running the Website Lead Auditor (`npm run ops:audit`)

### Default Smoke Test (Offline Sample Prospects)
```powershell
npm run ops:audit
```
Reads `../marketing/crm/prospect-input-sample.csv` (`EXAMPLE_DO_NOT_SEND` rows using reserved `.example` domains, skipping external network traffic) and writes `leads-crm.json` and `leads-crm.csv`.

### Custom Prospect Batch
```powershell
npm run ops:audit -- --input "D:\Development\Webora\marketing\crm\prospects-dec2026.csv"
```
- Uses a polite `8s` timeout, `1.5s` delay between public domains, and `WeboraSiteAudit/1.0 (+https://webora.design)` User-Agent.
- Evaluates HTTPS, `<meta name="viewport">`, `<title>`, `<meta name="description">`, WhatsApp/form/booking conversion CTAs, latency (`>2.5s`), and HTML payload bloat (`>600 KB`).
- Assigns `lead_score` (`0–100`), sets `pipeline_stage` (`QUALIFIED` when `score >= 50`, else `DISCOVERED`), maps the recommended WEBORA service, and drafts a diagnostic outreach message mentioning WEBORA's **60-minute live preview** offer.
- Deduplicates by normalized domain without overwriting existing `pipeline_stage` progress or `human_approved` status.

---

## 4. Running the Daily Briefing Engine (`npm run ops:brief`)

### Today's Briefing (IST Default)
```powershell
npm run ops:brief
```

### Specific Calendar Date
```powershell
npm run ops:brief -- --date 2026-12-16
```
Generates `D:\Development\Webora\marketing\reports\DAILY-BRIEF-2026-12-16.md` with four sections:
1. **Action Required (Human Approval Queue)** — Today's unapproved social/reel slots and qualified leads awaiting human review.
2. **Today's Content & Reel Execution** — Hook, format, asset path, and 3-day upcoming lookahead from `30-DAY-CONTENT-TRACKER.csv`.
3. **Lead Pipeline & Follow-Ups** — Pipeline stage distribution, due `next_followup_at` reminders, and inbound enquiries.
4. **System Health** — Calendar load count, storage/sync mode (`LOCAL_CRM_ONLY` or `SUPABASE_CONNECTED`), and approval-gate status.

---

## 5. Human-Approval Safety Gates (`human_approved`)

Autonomous scripts **never** send cold emails, DMs, or social posts automatically:
1. **Lead Outreach Gate:** `lead-auditor.mjs` writes every new lead with `human_approved = false`. In Postgres (`20261215193000_webora_crm_and_ops.sql`), `constraint webora_leads_outbound_approval_gate` blocks outbound leads from moving to `CONTACTED` unless `human_approved = true`.
2. **Content Publishing Gate:** `30-DAY-CONTENT-TRACKER.csv` initializes every item with `Status = DRAFT` and `Approved_By_Human = FALSE`. In Postgres, `constraint webora_content_publish_approval_gate` blocks `webora_content_queue` rows from entering `APPROVED`, `SCHEDULED`, or `PUBLISHED` unless `human_approved = true`.
3. **Review Workflow:** Inspect the daily briefing in `marketing/reports/`, edit any draft copy as needed, and explicitly flip `human_approved` (`true`) / `Approved_By_Human` (`TRUE`) only when ready to send or publish.
