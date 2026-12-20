import { execFileSync } from "node:child_process";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseCsv, loadLocalEnv, buildEveningDigest } from "./ops-core.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "../..");
const MARKETING_ROOT = path.resolve(REPO_ROOT, "../marketing");
const CALENDAR_PATH = path.join(
  MARKETING_ROOT,
  "calendar",
  "30-DAY-CONTENT-TRACKER.csv",
);
const CRM_JSON_PATH = path.join(MARKETING_ROOT, "crm", "leads-crm.json");
const REDDIT_QUEUE_PATH = path.join(
  MARKETING_ROOT,
  "community",
  "reddit-queue.json",
);
const REPORTS_DIR = path.join(MARKETING_ROOT, "reports");
const AUDIT_LOG_PATH = path.join(REPORTS_DIR, "ops-audit-log.jsonl");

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

function runOpsScript(scriptName, args = []) {
  const scriptPath = path.join(__dirname, scriptName);
  execFileSync(process.execPath, [scriptPath, ...args], {
    cwd: REPO_ROOT,
    stdio: "inherit",
  });
}

async function readAuditLogEntries() {
  if (!existsSync(AUDIT_LOG_PATH)) return [];
  const raw = await readFile(AUDIT_LOG_PATH, "utf8");
  const entries = [];
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      entries.push(JSON.parse(trimmed));
    } catch {
      // Ignore malformed trailing lines
    }
  }
  return entries;
}

async function logRoutineToSupabase(env, mode, dateStr, offlineSample) {
  const baseUrl = env.SUPABASE_URL?.trim().replace(/\/$/, "");
  const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!baseUrl || !serviceKey) return "LOCAL_ONLY";

  try {
    const res = await fetch(`${baseUrl}/rest/v1/webora_ops_logs`, {
      method: "POST",
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        "Content-Type": "application/json",
        Prefer: "return=minimal",
      },
      body: JSON.stringify({
        workflow_name: "daily-routine",
        action: `routine_${mode}`,
        entity_type: "ops_routine",
        status: "SUCCESS",
        details: { mode, dateStr, offlineSample },
      }),
      signal: AbortSignal.timeout(8000),
    });
    return res.ok ? "SUPABASE_LOGGED" : `SUPABASE_HTTP_${res.status}`;
  } catch {
    return "SUPABASE_UNREACHABLE_FALLBACK_LOCAL";
  }
}

async function main() {
  const mode = String(getArg("--mode", "morning")).toLowerCase();
  if (!["morning", "day", "evening"].includes(mode)) {
    throw new Error(
      `Invalid --mode "${mode}". Expected morning, day, or evening.`,
    );
  }

  const dateStr = getArg("--date", todayIstDateString());
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    throw new Error(`Invalid --date "${dateStr}". Expected YYYY-MM-DD.`);
  }

  const offlineSample = hasFlag("--offline-sample");
  const livePublish = hasFlag("--live-publish") && !offlineSample;
  const inputCsv = getArg("--input", "");
  await mkdir(REPORTS_DIR, { recursive: true });
  const env = loadLocalEnv(path.join(REPO_ROOT, ".env.local"));

  console.log(
    `=== WEBORA DAILY ROUTINE [${mode.toUpperCase()}] · ${dateStr}${offlineSample ? " · OFFLINE_SAMPLE" : ""}${livePublish ? " · LIVE_PUBLISH" : ""} ===`,
  );

  if (mode === "morning") {
    runOpsScript("reddit-scout.mjs", [
      "--date",
      dateStr,
      ...(offlineSample ? ["--offline-sample"] : []),
    ]);
    runOpsScript("daily-brief.mjs", ["--date", dateStr]);
  } else if (mode === "day") {
    runOpsScript(
      "lead-auditor.mjs",
      !offlineSample && inputCsv ? ["--input", inputCsv] : [],
    );
    runOpsScript("social-publisher.mjs", [
      "--date",
      dateStr,
      livePublish ? "--live" : "--dry-run",
    ]);
    runOpsScript("daily-brief.mjs", ["--date", dateStr]);
  } else if (mode === "evening") {
    runOpsScript("daily-brief.mjs", ["--date", dateStr]);

    const calendarRows = existsSync(CALENDAR_PATH)
      ? parseCsv(await readFile(CALENDAR_PATH, "utf8"))
      : [];
    const leads = existsSync(CRM_JSON_PATH)
      ? JSON.parse(await readFile(CRM_JSON_PATH, "utf8"))
      : [];
    const redditQueue = existsSync(REDDIT_QUEUE_PATH)
      ? JSON.parse(await readFile(REDDIT_QUEUE_PATH, "utf8"))
      : [];
    const auditLogEntries = await readAuditLogEntries();

    const digestMarkdown = buildEveningDigest({
      dateStr,
      calendarRows,
      leads,
      redditQueue,
      auditLogEntries,
    });

    const digestPath = path.join(REPORTS_DIR, `EVENING-DIGEST-${dateStr}.md`);
    await writeFile(digestPath, digestMarkdown, "utf8");
    console.log(`Evening performance & pipeline digest written to ${digestPath}.`);
  }

  const syncMode = await logRoutineToSupabase(
    env,
    mode,
    dateStr,
    offlineSample,
  );
  console.log(
    `=== WEBORA DAILY ROUTINE [${mode.toUpperCase()}] COMPLETE [${syncMode}] ===`,
  );
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
