import { readFile, appendFile, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  parseCsv,
  loadLocalEnv,
  evaluatePublishReadiness,
} from "./ops-core.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "../..");
const MARKETING_ROOT = path.resolve(REPO_ROOT, "../marketing");
const CALENDAR_PATH = path.join(
  MARKETING_ROOT,
  "calendar",
  "30-DAY-CONTENT-TRACKER.csv",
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

function resolveAssetPath(rawPath) {
  const trimmed = String(rawPath ?? "").trim();
  if (!trimmed) return "";
  if (path.isAbsolute(trimmed)) return trimmed;
  const fromMarketing = path.resolve(MARKETING_ROOT, trimmed);
  if (existsSync(fromMarketing)) return fromMarketing;
  return path.resolve(REPO_ROOT, trimmed);
}

function resolveMetaCreds(env) {
  const igUserId = (env.META_IG_USER_ID || env.IG_USER_ID || "").trim();
  const accessToken = (
    env.META_PAGE_ACCESS_TOKEN ||
    env.META_GRAPH_ACCESS_TOKEN ||
    ""
  ).trim();
  return { igUserId, accessToken, ready: Boolean(igUserId && accessToken) };
}

function resolveYoutubeCreds(env) {
  const accessToken = (env.YOUTUBE_ACCESS_TOKEN || "").trim();
  const hasOauthRefresh = Boolean(
    env.YOUTUBE_CLIENT_ID?.trim() &&
      env.YOUTUBE_CLIENT_SECRET?.trim() &&
      env.YOUTUBE_REFRESH_TOKEN?.trim(),
  );
  return {
    accessToken,
    hasOauthRefresh,
    ready: Boolean(accessToken || hasOauthRefresh),
  };
}

async function resolveYoutubeAccessToken(env) {
  if (env.YOUTUBE_ACCESS_TOKEN?.trim()) {
    return env.YOUTUBE_ACCESS_TOKEN.trim();
  }
  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: env.YOUTUBE_CLIENT_ID.trim(),
      client_secret: env.YOUTUBE_CLIENT_SECRET.trim(),
      refresh_token: env.YOUTUBE_REFRESH_TOKEN.trim(),
      grant_type: "refresh_token",
    }),
    signal: AbortSignal.timeout(10000),
  });
  if (!tokenRes.ok) {
    throw new Error(`YouTube OAuth token exchange HTTP ${tokenRes.status}`);
  }
  const data = await tokenRes.json();
  return String(data.access_token ?? "");
}

async function publishToInstagramMeta(row, env) {
  const { igUserId, accessToken } = resolveMetaCreds(env);
  const mediaBaseUrl = env.PUBLIC_MEDIA_BASE_URL?.trim().replace(/\/$/, "");
  if (!mediaBaseUrl) {
    return {
      published: false,
      detail:
        "Skipped Meta API call: PUBLIC_MEDIA_BASE_URL required by Meta Graph API container endpoint",
    };
  }
  const fileName = path.basename(String(row.Asset_Path ?? ""));
  const publicMediaUrl = `${mediaBaseUrl}/${encodeURIComponent(fileName)}`;
  const isReel = /REEL|VIDEO|SHORT/i.test(String(row.Format ?? ""));

  const createParams = new URLSearchParams({
    caption: `${row.Title}\n\n${row.Hook}`,
    access_token: accessToken,
    ...(isReel
      ? { media_type: "REELS", video_url: publicMediaUrl }
      : { image_url: publicMediaUrl }),
  });

  const containerRes = await fetch(
    `https://graph.facebook.com/v21.0/${encodeURIComponent(igUserId)}/media`,
    {
      method: "POST",
      body: createParams,
      signal: AbortSignal.timeout(15000),
    },
  );
  if (!containerRes.ok) {
    return {
      published: false,
      detail: `Meta container creation HTTP ${containerRes.status}`,
    };
  }
  const containerData = await containerRes.json();
  const publishParams = new URLSearchParams({
    creation_id: String(containerData.id ?? ""),
    access_token: accessToken,
  });
  const publishRes = await fetch(
    `https://graph.facebook.com/v21.0/${encodeURIComponent(igUserId)}/media_publish`,
    {
      method: "POST",
      body: publishParams,
      signal: AbortSignal.timeout(15000),
    },
  );
  if (!publishRes.ok) {
    return {
      published: false,
      detail: `Meta media_publish HTTP ${publishRes.status}`,
    };
  }
  const publishData = await publishRes.json();
  return {
    published: true,
    externalPostId: String(publishData.id ?? ""),
    detail: "Published via Meta Graph API v21.0",
  };
}

async function publishToYoutubeShorts(row, assetPath, env) {
  const accessToken = await resolveYoutubeAccessToken(env);
  const videoBytes = await readFile(assetPath);
  const metadata = {
    snippet: {
      title: String(row.Title ?? "Webora Short").slice(0, 95),
      description: `${row.Hook}\n\nhttps://webora.design`,
      categoryId: "28",
    },
    status: {
      privacyStatus: env.YOUTUBE_PRIVACY_STATUS?.trim() || "private",
      selfDeclaredMadeForKids: false,
    },
  };

  const initRes = await fetch(
    "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json; charset=UTF-8",
        "X-Upload-Content-Length": String(videoBytes.byteLength),
        "X-Upload-Content-Type": "video/mp4",
      },
      body: JSON.stringify(metadata),
      signal: AbortSignal.timeout(15000),
    },
  );
  const uploadUrl = initRes.headers.get("location");
  if (!initRes.ok || !uploadUrl) {
    return {
      published: false,
      detail: `YouTube resumable upload init HTTP ${initRes.status}`,
    };
  }
  const uploadRes = await fetch(uploadUrl, {
    method: "PUT",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "video/mp4",
    },
    body: videoBytes,
    signal: AbortSignal.timeout(60000),
  });
  if (!uploadRes.ok) {
    return {
      published: false,
      detail: `YouTube media upload HTTP ${uploadRes.status}`,
    };
  }
  const uploaded = await uploadRes.json();
  return {
    published: true,
    externalPostId: String(uploaded.id ?? ""),
    detail: "Uploaded via YouTube Data API v3",
  };
}

async function fetchRemoteContentQueue(env, dateStr, checkAll) {
  const baseUrl = env.SUPABASE_URL?.trim().replace(/\/$/, "");
  const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!baseUrl || !serviceKey) return [];

  try {
    const res = await fetch(
      `${baseUrl}/rest/v1/webora_content_queue?select=*&order=scheduled_for.asc`,
      {
        headers: {
          apikey: serviceKey,
          Authorization: `Bearer ${serviceKey}`,
          Accept: "application/json",
        },
        signal: AbortSignal.timeout(8000),
      },
    );
    if (!res.ok) return [];
    const items = await res.json();
    if (!Array.isArray(items)) return [];
    return items
      .map((item) => ({
        Day: `DB:${String(item.id ?? "").slice(0, 6)}`,
        Date: item.scheduled_for ? String(item.scheduled_for).slice(0, 10) : "",
        Channel: String(item.platform ?? ""),
        Format: String(item.format ?? "POST"),
        Title: String(item.title ?? ""),
        Hook: String(item.caption ?? ""),
        Asset_Path: String(item.asset_path ?? ""),
        Status: String(item.status ?? "DRAFT"),
        Approved_By_Human: item.human_approved === true ? "TRUE" : "FALSE",
      }))
      .filter((row) => (checkAll ? true : row.Date === dateStr));
  } catch {
    return [];
  }
}

async function syncLogToSupabase(env, entries) {
  const baseUrl = env.SUPABASE_URL?.trim().replace(/\/$/, "");
  const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!baseUrl || !serviceKey || entries.length === 0) return "LOCAL_LOG_ONLY";

  try {
    const payload = entries.map((entry) => ({
      workflow_name: "social-publisher",
      action: entry.mode === "EXECUTE" ? "publish_attempt" : "dry_run_gate_check",
      entity_type: "webora_content_queue",
      status: entry.published ? "SUCCESS" : "SKIPPED",
      details: entry,
    }));
    const res = await fetch(`${baseUrl}/rest/v1/webora_ops_logs`, {
      method: "POST",
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        "Content-Type": "application/json",
        Prefer: "return=minimal",
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(8000),
    });
    return res.ok ? "SUPABASE_LOGGED" : `SUPABASE_HTTP_${res.status}`;
  } catch {
    return "SUPABASE_UNREACHABLE_FALLBACK_LOCAL";
  }
}

async function main() {
  const dateStr = getArg("--date", todayIstDateString());
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    throw new Error(`Invalid --date "${dateStr}". Expected YYYY-MM-DD.`);
  }
  const executeLive = hasFlag("--execute") && !hasFlag("--dry-run");
  const checkAll = hasFlag("--all");
  const mode = executeLive ? "EXECUTE" : "DRY_RUN";

  if (!existsSync(CALENDAR_PATH)) {
    throw new Error(`Content calendar CSV not found: ${CALENDAR_PATH}`);
  }
  await mkdir(REPORTS_DIR, { recursive: true });

  const env = loadLocalEnv(path.join(REPO_ROOT, ".env.local"));
  const hasMetaCreds = resolveMetaCreds(env).ready;
  const hasYoutubeCreds = resolveYoutubeCreds(env).ready;

  const calendarRows = parseCsv(await readFile(CALENDAR_PATH, "utf8"));
  const remoteRows = await fetchRemoteContentQueue(env, dateStr, checkAll);
  const localTargets = checkAll
    ? calendarRows
    : calendarRows.filter((row) => row.Date === dateStr);
  const targetRows = [...localTargets, ...remoteRows];

  const auditEntries = [];

  for (const row of targetRows) {
    const resolvedAsset = resolveAssetPath(row.Asset_Path);
    const assetExists = Boolean(resolvedAsset && existsSync(resolvedAsset));
    const readiness = evaluatePublishReadiness(row, {
      assetExists,
      hasMetaCreds,
      hasYoutubeCreds,
    });

    let published = false;
    let externalPostId = "";
    let executionDetail =
      mode === "DRY_RUN"
        ? "Dry-run mode active (no external API calls executed)"
        : readiness.reason;

    if (mode === "EXECUTE" && readiness.ready) {
      const channel = String(row.Channel ?? "").toUpperCase();
      if (channel === "INSTAGRAM" || channel === "FACEBOOK") {
        const res = await publishToInstagramMeta(row, env);
        published = res.published;
        externalPostId = res.externalPostId || "";
        executionDetail = res.detail;
      } else if (channel === "YOUTUBE_SHORTS") {
        const res = await publishToYoutubeShorts(row, resolvedAsset, env);
        published = res.published;
        externalPostId = res.externalPostId || "";
        executionDetail = res.detail;
      }
    }

    auditEntries.push({
      timestamp: new Date().toISOString(),
      dateStr,
      mode,
      day: row.Day,
      channel: row.Channel,
      format: row.Format,
      title: row.Title,
      ready: readiness.ready,
      reason: readiness.reason,
      published,
      externalPostId,
      executionDetail,
    });
  }

  if (auditEntries.length > 0) {
    const jsonl = `${auditEntries.map((item) => JSON.stringify(item)).join("\n")}\n`;
    await appendFile(AUDIT_LOG_PATH, jsonl, "utf8");
  }

  const syncMode = await syncLogToSupabase(env, auditEntries);
  const readyCount = auditEntries.filter((e) => e.ready).length;
  console.log(
    `Social publisher [${mode}] checked ${auditEntries.length} slot(s) for ${checkAll ? "ALL_DATES" : dateStr}: ${readyCount} ready, ${auditEntries.length - readyCount} blocked -> logged to ${AUDIT_LOG_PATH} [${syncMode}].`,
  );
  for (const entry of auditEntries) {
    console.log(
      `  - Day ${entry.day} (${entry.channel}): ${entry.ready ? "READY" : "BLOCKED"} — ${entry.reason}`,
    );
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
