import { readFile, writeFile, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { normalizeDomain, buildOnboardingDocuments } from "./ops-core.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "../..");
const MARKETING_ROOT = path.resolve(REPO_ROOT, "../marketing");
const CRM_JSON_PATH = path.join(MARKETING_ROOT, "crm", "leads-crm.json");
const ONBOARDING_DIR = path.join(MARKETING_ROOT, "onboarding");

function getArg(flag, fallback) {
  const index = process.argv.indexOf(flag);
  return index !== -1 && process.argv[index + 1]
    ? process.argv[index + 1]
    : fallback;
}

function hasFlag(flag) {
  return process.argv.includes(flag);
}

function todayIstDateString() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function mapRecommendedServiceToTier(recommendedService) {
  const val = String(recommendedService ?? "").toLowerCase();
  if (/e-?commerce|catalogue|store/.test(val)) return "E-Commerce / Custom";
  if (/landing/.test(val)) return "Launchpad";
  if (/memory|gift/.test(val)) return "Memory Gifts";
  return "Business Growth";
}

async function main() {
  const dateStr = getArg("--date", todayIstDateString());
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    throw new Error(`Invalid --date "${dateStr}". Expected YYYY-MM-DD.`);
  }

  const leadDomainArg = getArg("--lead-domain", "");
  const isSample = hasFlag("--sample") || !leadDomainArg;

  await mkdir(ONBOARDING_DIR, { recursive: true });

  const leads = existsSync(CRM_JSON_PATH)
    ? JSON.parse(await readFile(CRM_JSON_PATH, "utf8"))
    : [];

  let matchedLead = null;
  if (leadDomainArg) {
    const targetDomain = normalizeDomain(leadDomainArg);
    matchedLead =
      leads.find(
        (lead) =>
          normalizeDomain(lead.website_url) === targetDomain ||
          lead.normalized_domain === targetDomain,
      ) || null;
    if (!matchedLead) {
      throw new Error(
        `No CRM lead matching domain "${leadDomainArg}" found in ${CRM_JSON_PATH}.`,
      );
    }
  } else if (isSample && leads.length > 0) {
    matchedLead = leads[0];
  }

  const businessName = getArg(
    "--business",
    matchedLead?.business_name ||
      "EXAMPLE_DO_NOT_SEND — Studio Vana Interiors",
  );
  const clientName = getArg("--client", `${businessName} Leadership Team`);
  const serviceTier = getArg(
    "--tier",
    matchedLead
      ? mapRecommendedServiceToTier(matchedLead.recommended_service)
      : "Business Growth",
  );
  const totalAmount = getArg("--amount", "");
  const advancePercent = Number(getArg("--advance", "50"));
  const currency = getArg("--currency", "");

  const onboarding = buildOnboardingDocuments({
    clientName,
    businessName,
    serviceTier,
    totalAmount: totalAmount || undefined,
    advancePercent,
    currency: currency || undefined,
    dateStr,
  });

  const baseName = `ONBOARDING-${onboarding.slug}-${dateStr}`;
  const mdPath = path.join(ONBOARDING_DIR, `${baseName}.md`);
  const htmlPath = path.join(ONBOARDING_DIR, `${baseName}.html`);

  await writeFile(mdPath, onboarding.markdown, "utf8");
  await writeFile(htmlPath, onboarding.html, "utf8");

  console.log(
    `Onboarding & invoice draft [${onboarding.invoiceRef}] (${onboarding.tierLabel} · Total ${onboarding.formattedTotal}, Kickoff ${onboarding.formattedAdvance}) generated:\n  - Markdown: ${mdPath}\n  - Printable HTML: ${htmlPath}`,
  );
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
