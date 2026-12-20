import { readFile, writeFile, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import {
  parseCsv,
  stringifyCsv,
  loadLocalEnv,
  normalizeDomain,
  analyzeHtmlSignals,
  mergeContactPageSignals,
  scoreLead,
  deduplicateLeads,
} from "./ops-core.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "../..");
const MARKETING_ROOT = path.resolve(REPO_ROOT, "../marketing");
const CRM_DIR = path.join(MARKETING_ROOT, "crm");
const DEFAULT_INPUT = path.join(CRM_DIR, "prospect-input-sample.csv");
const CRM_JSON_PATH = path.join(CRM_DIR, "leads-crm.json");
const CRM_CSV_PATH = path.join(CRM_DIR, "leads-crm.csv");

const CRM_COLUMNS = [
  "id",
  "created_at",
  "updated_at",
  "business_name",
  "website_url",
  "normalized_domain",
  "industry",
  "location",
  "public_contact",
  "social_profile",
  "lead_score",
  "pipeline_stage",
  "recommended_service",
  "identified_problem",
  "source",
  "audit_mode",
  "human_approved",
  "next_followup_at",
  "outreach_draft",
  "notes",
];

function getArg(flag, fallback) {
  const index = process.argv.indexOf(flag);
  return index !== -1 && process.argv[index + 1]
    ? process.argv[index + 1]
    : fallback;
}

function hasFlag(flag) {
  return process.argv.includes(flag);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function fetchPublicWebsiteHttp(rawUrl) {
  const domain = normalizeDomain(rawUrl);
  if (!domain) {
    return { html: "", meta: { status: 0, fetchError: "no_url" } };
  }
  if (domain.endsWith(".example") || domain === "example.invalid") {
    return {
      html: "",
      meta: {
        status: 0,
        finalUrl: rawUrl,
        fetchError: "reserved_example_domain_offline",
      },
    };
  }
  const target = /^[a-z][a-z0-9+.-]*:\/\//i.test(rawUrl)
    ? rawUrl
    : `https://${rawUrl}`;
  const started = performance.now();
  try {
    const response = await fetch(target, {
      method: "GET",
      headers: {
        "User-Agent": "WeboraSiteAudit/1.0 (+https://webora.design)",
        Accept:
          "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "en-IN,en;q=0.9",
      },
      redirect: "follow",
      signal: AbortSignal.timeout(15000),
    });
    const html = await response.text();
    return {
      html,
      meta: {
        status: response.status,
        finalUrl: response.url || target,
        latencyMs: Math.round(performance.now() - started),
        byteLength: Buffer.byteLength(html, "utf8"),
      },
    };
  } catch (error) {
    return {
      html: "",
      meta: {
        status: 0,
        finalUrl: target,
        latencyMs: Math.round(performance.now() - started),
        fetchError: error instanceof Error ? error.message : "fetch_failed",
      },
    };
  }
}

async function findSecondaryContactLink(page, baseUrl) {
  try {
    const origin = new URL(baseUrl).origin;
    const links = await page.evaluate(() =>
      Array.from(document.querySelectorAll("a[href]")).map((a) => ({
        href: a.getAttribute("href") || "",
        text: (a.textContent || "").trim(),
      })),
    );
    for (const item of links) {
      if (!item.href || /^(mailto:|tel:|javascript:|#)/i.test(item.href)) {
        continue;
      }
      let resolved;
      try {
        resolved = new URL(item.href, baseUrl);
      } catch {
        continue;
      }
      if (resolved.origin !== origin) continue;
      if (resolved.pathname === new URL(baseUrl).pathname) continue;
      if (
        /\/(?:contact|book|booking|appointment|track|enquire|enquiry|get-in-touch)/i.test(
          resolved.pathname,
        ) ||
        /\b(?:contact|book|appointment|track)\b/i.test(item.text)
      ) {
        return resolved.toString();
      }
    }
  } catch {
    // Ignore link inspection errors
  }
  return "";
}

async function auditWebsiteWithPlaywright(browser, rawUrl) {
  const domain = normalizeDomain(rawUrl);
  if (!domain) {
    return analyzeHtmlSignals("", { status: 0, fetchError: "no_url" });
  }
  if (domain.endsWith(".example") || domain === "example.invalid") {
    return analyzeHtmlSignals("", {
      status: 0,
      finalUrl: rawUrl,
      fetchError: "reserved_example_domain_offline",
    });
  }

  const target = /^[a-z][a-z0-9+.-]*:\/\//i.test(rawUrl)
    ? rawUrl
    : `https://${rawUrl}`;
  const context = await browser.newContext({
    userAgent: "WeboraSiteAudit/1.0 (+https://webora.design)",
    viewport: { width: 1440, height: 900 },
    ignoreHTTPSErrors: false,
  });
  const page = await context.newPage();
  const started = performance.now();

  try {
    const response = await page.goto(target, {
      waitUntil: "domcontentloaded",
      timeout: 12000,
    });
    await page.waitForLoadState("networkidle", { timeout: 2500 }).catch(() => {});
    await page.waitForTimeout(800);
    const html = await page.content();
    const finalUrl = page.url() || target;
    let signals = analyzeHtmlSignals(html, {
      status: response ? response.status() : 200,
      finalUrl,
      latencyMs: Math.round(performance.now() - started),
      byteLength: Buffer.byteLength(html, "utf8"),
    });

    if (
      signals.reachable &&
      (!signals.hasFormElement || !signals.hasBookingOrEnquiryCta)
    ) {
      const contactUrl = await findSecondaryContactLink(page, finalUrl);
      if (contactUrl) {
        try {
          const contactRes = await page.goto(contactUrl, {
            waitUntil: "domcontentloaded",
            timeout: 12000,
          });
          await page
            .waitForLoadState("networkidle", { timeout: 2000 })
            .catch(() => {});
          const contactHtml = await page.content();
          const contactSignals = analyzeHtmlSignals(contactHtml, {
            status: contactRes ? contactRes.status() : 200,
            finalUrl: page.url() || contactUrl,
          });
          signals = mergeContactPageSignals(signals, contactSignals);
        } catch {
          // Keep homepage signals when secondary route times out
        }
      }
    }

    return signals;
  } catch (error) {
    return analyzeHtmlSignals("", {
      status: 0,
      finalUrl: target,
      latencyMs: Math.round(performance.now() - started),
      fetchError: error instanceof Error ? error.message : "navigation_failed",
    });
  } finally {
    await context.close();
  }
}

async function syncLeadsToSupabase(env, leads, auditedCount) {
  const baseUrl = env.SUPABASE_URL?.trim().replace(/\/$/, "");
  const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!baseUrl || !serviceKey) return "LOCAL_CRM_ONLY";

  const headers = {
    apikey: serviceKey,
    Authorization: `Bearer ${serviceKey}`,
    "Content-Type": "application/json",
    Prefer: "resolution=merge-duplicates,return=minimal",
  };

  const dbPayload = leads.map((lead) => ({
    id: lead.id,
    created_at: lead.created_at,
    updated_at: lead.updated_at,
    business_name: lead.business_name,
    website_url: lead.website_url || "",
    industry: lead.industry || "",
    location: lead.location || "",
    public_contact: lead.public_contact || "",
    social_profile: lead.social_profile || "",
    identified_problem: lead.identified_problem || "",
    recommended_service: lead.recommended_service || "",
    lead_score: lead.lead_score,
    pipeline_stage: lead.pipeline_stage,
    next_followup_at: lead.next_followup_at || null,
    source: lead.source || "WEBSITE_AUDIT",
    outreach_draft: lead.outreach_draft || "",
    human_approved: Boolean(lead.human_approved),
    notes: lead.notes || "",
  }));

  try {
    const upsertRes = await fetch(
      `${baseUrl}/rest/v1/webora_leads?on_conflict=id`,
      {
        method: "POST",
        headers,
        body: JSON.stringify(dbPayload),
        signal: AbortSignal.timeout(10000),
      },
    );
    if (!upsertRes.ok) {
      return `SUPABASE_ERROR_HTTP_${upsertRes.status}`;
    }
    await fetch(`${baseUrl}/rest/v1/webora_ops_logs`, {
      method: "POST",
      headers: { ...headers, Prefer: "return=minimal" },
      body: JSON.stringify({
        workflow_name: "lead-auditor",
        action: "batch_audit_upsert",
        entity_type: "webora_leads",
        status: "SUCCESS",
        details: { audited: auditedCount, total_crm_leads: leads.length },
      }),
      signal: AbortSignal.timeout(8000),
    });
    return "SUPABASE_SYNCED";
  } catch {
    return "SUPABASE_UNREACHABLE_FALLBACK_LOCAL";
  }
}

/**
 * Audit a prospect URL via Playwright first (when available), automatically
 * retrying with polite standard HTTP GET before marking any site unreachable.
 */
export async function auditWithFallback(
  rawUrl,
  { playwrightAudit = null, httpFetch = fetchPublicWebsiteHttp } = {},
) {
  if (typeof playwrightAudit === "function") {
    try {
      const pwSignals = await playwrightAudit(rawUrl);
      if (pwSignals && pwSignals.reachable) {
        return { signals: pwSignals, audit_mode: "playwright" };
      }
      // Retry via polite HTTP GET to eliminate false headless bot-blocks/timeouts
      const { html, meta } = await httpFetch(rawUrl);
      const httpSignals = analyzeHtmlSignals(html, meta);
      if (httpSignals.reachable) {
        return { signals: httpSignals, audit_mode: "http_fallback" };
      }
      return { signals: httpSignals, audit_mode: "unreachable" };
    } catch {
      const { html, meta } = await httpFetch(rawUrl);
      const httpSignals = analyzeHtmlSignals(html, meta);
      return {
        signals: httpSignals,
        audit_mode: httpSignals.reachable ? "http_fallback" : "unreachable",
      };
    }
  }

  const { html, meta } = await httpFetch(rawUrl);
  const httpSignals = analyzeHtmlSignals(html, meta);
  return {
    signals: httpSignals,
    audit_mode: httpSignals.reachable ? "http_fallback" : "unreachable",
  };
}

async function main() {
  const inputPath = path.resolve(getArg("--input", DEFAULT_INPUT));
  const useRender = !hasFlag("--no-render");
  if (!existsSync(inputPath)) {
    throw new Error(`Prospect input CSV not found: ${inputPath}`);
  }
  await mkdir(CRM_DIR, { recursive: true });

  const env = loadLocalEnv(path.join(REPO_ROOT, ".env.local"));
  const prospects = parseCsv(await readFile(inputPath, "utf8"));
  const existingLeads = existsSync(CRM_JSON_PATH)
    ? JSON.parse(await readFile(CRM_JSON_PATH, "utf8"))
    : [];

  let browser = null;
  let auditMode = "HTTP_FETCH";
  if (useRender) {
    try {
      browser = await chromium.launch();
      auditMode = "PLAYWRIGHT_RENDERED_DOM";
    } catch {
      auditMode = "HTTP_FETCH_FALLBACK";
    }
  }

  const audited = [];
  try {
    for (let i = 0; i < prospects.length; i++) {
      const prospect = prospects[i];
      const domain = normalizeDomain(prospect.website_url);
      if (i > 0 && domain && !domain.endsWith(".example")) {
        await sleep(1500);
      }
      const { signals, audit_mode } = await auditWithFallback(
        prospect.website_url,
        {
          playwrightAudit: browser
            ? (url) => auditWebsiteWithPlaywright(browser, url)
            : null,
          httpFetch: fetchPublicWebsiteHttp,
        },
      );
      const scored = scoreLead(signals, prospect);
      audited.push({
        ...prospect,
        ...scored,
        audit_mode,
        source: "WEBSITE_AUDIT",
        human_approved: false,
      });
    }
  } finally {
    if (browser) await browser.close();
  }

  const merged = deduplicateLeads(existingLeads, audited);
  await writeFile(CRM_JSON_PATH, `${JSON.stringify(merged, null, 2)}\n`, "utf8");
  await writeFile(CRM_CSV_PATH, stringifyCsv(merged, CRM_COLUMNS), "utf8");

  const syncMode = await syncLeadsToSupabase(env, merged, audited.length);
  console.log(
    `Audited ${audited.length} prospect(s) [${auditMode}] -> ${merged.length} deduplicated CRM lead(s) saved to ${CRM_JSON_PATH} [${syncMode}].`,
  );
}

const isDirectRun =
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
