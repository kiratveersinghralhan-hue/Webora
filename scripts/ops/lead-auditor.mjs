import { readFile, writeFile, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  parseCsv,
  stringifyCsv,
  loadLocalEnv,
  normalizeDomain,
  analyzeHtmlSignals,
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

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function fetchPublicWebsite(rawUrl) {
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
        Accept: "text/html,application/xhtml+xml",
      },
      redirect: "follow",
      signal: AbortSignal.timeout(8000),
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

async function main() {
  const inputPath = path.resolve(getArg("--input", DEFAULT_INPUT));
  if (!existsSync(inputPath)) {
    throw new Error(`Prospect input CSV not found: ${inputPath}`);
  }
  await mkdir(CRM_DIR, { recursive: true });

  const env = loadLocalEnv(path.join(REPO_ROOT, ".env.local"));
  const prospects = parseCsv(await readFile(inputPath, "utf8"));
  const existingLeads = existsSync(CRM_JSON_PATH)
    ? JSON.parse(await readFile(CRM_JSON_PATH, "utf8"))
    : [];

  const audited = [];
  for (let i = 0; i < prospects.length; i++) {
    const prospect = prospects[i];
    if (i > 0 && prospect.website_url && !normalizeDomain(prospect.website_url).endsWith(".example")) {
      await sleep(1500);
    }
    const { html, meta } = await fetchPublicWebsite(prospect.website_url);
    const signals = analyzeHtmlSignals(html, meta);
    const scored = scoreLead(signals, prospect);
    audited.push({
      ...prospect,
      ...scored,
      source: "WEBSITE_AUDIT",
      human_approved: false,
    });
  }

  const merged = deduplicateLeads(existingLeads, audited);
  await writeFile(CRM_JSON_PATH, `${JSON.stringify(merged, null, 2)}\n`, "utf8");
  await writeFile(CRM_CSV_PATH, stringifyCsv(merged, CRM_COLUMNS), "utf8");

  const syncMode = await syncLeadsToSupabase(env, merged, audited.length);
  console.log(
    `Audited ${audited.length} prospect(s) -> ${merged.length} deduplicated CRM lead(s) saved to ${CRM_JSON_PATH} [${syncMode}].`,
  );
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
