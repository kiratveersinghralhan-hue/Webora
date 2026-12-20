import { readFile, writeFile, mkdir, readdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  parseCsv,
  loadLocalEnv,
  buildDailyBrief,
  buildOpsDashboardHtml,
} from "./ops-core.mjs";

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
const PROPOSALS_DIR = path.join(MARKETING_ROOT, "proposals");
const PREVIEWS_DIR = path.join(MARKETING_ROOT, "previews");
const DASHBOARD_DIR = path.join(MARKETING_ROOT, "dashboard");
const REPORTS_DIR = path.join(MARKETING_ROOT, "reports");
const CAROUSEL_01_DIR = path.join(
  MARKETING_ROOT,
  "carousels",
  "carousel-01-60min-preview",
);
const REEL_01_DIR = path.join(MARKETING_ROOT, "reels", "reel-01-60min-preview");
const REEL_01_MP4 = path.join(
  MARKETING_ROOT,
  "reels",
  "reel-01-60min-preview.mp4",
);

function getArg(flag, fallback) {
  const index = process.argv.indexOf(flag);
  return index !== -1 && process.argv[index + 1]
    ? process.argv[index + 1]
    : fallback;
}

function todayIstDateString() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

async function fetchSupabaseRecords(env) {
  const baseUrl = env.SUPABASE_URL?.trim().replace(/\/$/, "");
  const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!baseUrl || !serviceKey) {
    return { remoteLeads: null, remoteEnquiries: [], syncStatus: "LOCAL_CRM_ONLY" };
  }
  const headers = {
    apikey: serviceKey,
    Authorization: `Bearer ${serviceKey}`,
    Accept: "application/json",
  };
  try {
    const [leadsRes, enquiriesRes] = await Promise.all([
      fetch(`${baseUrl}/rest/v1/webora_leads?select=*&order=lead_score.desc`, {
        headers,
        signal: AbortSignal.timeout(8000),
      }),
      fetch(
        `${baseUrl}/rest/v1/project_enquiries?select=id,created_at,business_name,project_type,status&order=created_at.desc&limit=25`,
        {
          headers,
          signal: AbortSignal.timeout(8000),
        },
      ),
    ]);
    const remoteLeads = leadsRes.ok ? await leadsRes.json() : null;
    const remoteEnquiries = enquiriesRes.ok ? await enquiriesRes.json() : [];
    return {
      remoteLeads,
      remoteEnquiries,
      syncStatus: leadsRes.ok ? "SUPABASE_CONNECTED" : `SUPABASE_HTTP_${leadsRes.status}`,
    };
  } catch {
    return {
      remoteLeads: null,
      remoteEnquiries: [],
      syncStatus: "SUPABASE_UNREACHABLE_FALLBACK_LOCAL",
    };
  }
}

async function main() {
  const dateStr = getArg("--date", todayIstDateString());
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    throw new Error(`Invalid --date "${dateStr}". Expected YYYY-MM-DD.`);
  }

  await mkdir(REPORTS_DIR, { recursive: true });
  await mkdir(DASHBOARD_DIR, { recursive: true });
  const env = loadLocalEnv(path.join(REPO_ROOT, ".env.local"));

  const calendarRows = existsSync(CALENDAR_PATH)
    ? parseCsv(await readFile(CALENDAR_PATH, "utf8"))
    : [];
  const localLeads = existsSync(CRM_JSON_PATH)
    ? JSON.parse(await readFile(CRM_JSON_PATH, "utf8"))
    : [];
  const redditQueue = existsSync(REDDIT_QUEUE_PATH)
    ? JSON.parse(await readFile(REDDIT_QUEUE_PATH, "utf8"))
    : [];
  const proposals = existsSync(PROPOSALS_DIR)
    ? (await readdir(PROPOSALS_DIR)).filter((name) => name.endsWith(".md"))
    : [];

  const carouselSlides = [];
  for (let i = 1; i <= 6; i++) {
    const fileName = `slide-${String(i).padStart(2, "0")}.png`;
    if (existsSync(path.join(CAROUSEL_01_DIR, fileName))) {
      carouselSlides.push(
        `../carousels/carousel-01-60min-preview/${fileName}`,
      );
    }
  }
  const carouselCaptionPath = path.join(CAROUSEL_01_DIR, "caption.txt");
  const carouselCaption = existsSync(carouselCaptionPath)
    ? (await readFile(carouselCaptionPath, "utf8")).trim()
    : "";

  const reelFrames = [];
  for (let i = 1; i <= 6; i++) {
    const fileName = `scene-${String(i).padStart(2, "0")}.png`;
    if (existsSync(path.join(REEL_01_DIR, fileName))) {
      reelFrames.push(`../reels/reel-01-60min-preview/${fileName}`);
    }
  }
  const reelCaptionPath = path.join(REEL_01_DIR, "caption.txt");
  const reelCaption = existsSync(reelCaptionPath)
    ? (await readFile(reelCaptionPath, "utf8")).trim()
    : "";
  const mediaStatus = {
    carouselSlides,
    carouselCaption,
    reelMp4Available: existsSync(REEL_01_MP4),
    reelFrames,
    reelCaption,
  };

  const { remoteLeads, remoteEnquiries, syncStatus } =
    await fetchSupabaseRecords(env);
  const leads = Array.isArray(remoteLeads) ? remoteLeads : localLeads;

  const markdown = buildDailyBrief({
    dateStr,
    calendarRows,
    leads,
    enquiries: remoteEnquiries,
    syncStatus,
  });

  const previewMap = {};
  if (existsSync(PREVIEWS_DIR)) {
    const entries = await readdir(PREVIEWS_DIR, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const htmlAbs = path.join(PREVIEWS_DIR, entry.name, "index.html");
      const desktopAbs = path.join(PREVIEWS_DIR, entry.name, "preview-desktop.png");
      const mobileAbs = path.join(PREVIEWS_DIR, entry.name, "preview-mobile.png");
      if (existsSync(htmlAbs)) {
        previewMap[entry.name] = {
          htmlRelPath: `../previews/${entry.name}/index.html`,
          desktopPngPath: desktopAbs,
          mobilePngPath: mobileAbs,
        };
      }
    }
  }

  const dashboardHtml = buildOpsDashboardHtml({
    dateStr,
    calendarRows,
    leads,
    redditQueue,
    proposals,
    mediaStatus,
    previewMap,
    syncStatus,
  });

  const outPath = path.join(REPORTS_DIR, `DAILY-BRIEF-${dateStr}.md`);
  const dashboardPath = path.join(DASHBOARD_DIR, "index.html");
  await writeFile(outPath, markdown, "utf8");
  await writeFile(dashboardPath, dashboardHtml, "utf8");
  console.log(
    `Daily operations briefing written to ${outPath} and visual console updated at ${dashboardPath} [${syncStatus}].`,
  );
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
