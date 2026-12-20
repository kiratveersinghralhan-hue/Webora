import { readFile, writeFile, appendFile, mkdir, readdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import {
  parseCsv,
  stringifyCsv,
  loadLocalEnv,
  evaluatePublishReadiness,
  buildIgAudioQueryUrl,
  buildIgReelContainerPayload,
  buildYoutubeShortMetadata,
  formatMetaTokenHint,
  resolveJpegCarouselOutputPath,
} from "./ops-core.mjs";
import { resolveFfmpegPath } from "./media-renderer.mjs";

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

const CALENDAR_COLUMNS = [
  "Day",
  "Date",
  "Channel",
  "Format",
  "Title",
  "Hook",
  "Asset_Path",
  "Status",
  "Approved_By_Human",
  "Published_URL",
  "Notes",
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

function todayIstDateString() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function resolveAssetPath(rawPath) {
  const trimmed = String(rawPath ?? "").trim();
  if (!trimmed) return "";
  if (path.isAbsolute(trimmed)) return trimmed;
  const fromMarketing = path.resolve(MARKETING_ROOT, trimmed);
  if (existsSync(fromMarketing)) return fromMarketing;
  return path.resolve(REPO_ROOT, trimmed);
}

function resolveMetaCreds(env) {
  const version = String(env.META_GRAPH_VERSION || "v26.0").trim();
  const igUserId = (env.META_IG_USER_ID || env.IG_USER_ID || "").trim();
  const pageId = String(env.META_PAGE_ID || "").trim();
  const accessToken = (
    env.META_PAGE_ACCESS_TOKEN ||
    env.META_GRAPH_ACCESS_TOKEN ||
    ""
  ).trim();
  return {
    version,
    igUserId,
    pageId,
    accessToken,
    igReady: Boolean(igUserId && accessToken),
    fbReady: Boolean(pageId && accessToken),
  };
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

async function checkIgPublishingQuota(meta) {
  const url = `https://graph.facebook.com/${encodeURIComponent(meta.version)}/${encodeURIComponent(meta.igUserId)}/content_publishing_limit?fields=quota_usage,config&access_token=${encodeURIComponent(meta.accessToken)}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(10000) });
  if (!res.ok) {
    throw new Error(`IG quota check HTTP ${res.status}`);
  }
  const payload = await res.json();
  const entry = Array.isArray(payload?.data) ? payload.data[0] : payload;
  const usage = Number(entry?.quota_usage ?? 0);
  const total = Number(entry?.config?.quota_total ?? 50);
  return { allowed: usage < total, usage, total };
}

async function lookupIgAudioId(meta, audioQuery) {
  try {
    const url = buildIgAudioQueryUrl({
      version: meta.version,
      igUserId: meta.igUserId,
      accessToken: meta.accessToken,
      query: audioQuery,
    });
    const res = await fetch(url, { signal: AbortSignal.timeout(10000) });
    if (!res.ok) return "";
    const data = await res.json();
    const first = Array.isArray(data?.data) ? data.data[0] : null;
    return first?.id ? String(first.id) : "";
  } catch {
    return "";
  }
}

async function pollIgContainer(meta, containerId, timeoutMs = 120000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const url = `https://graph.facebook.com/${encodeURIComponent(meta.version)}/${encodeURIComponent(containerId)}?fields=status_code,status&access_token=${encodeURIComponent(meta.accessToken)}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(10000) });
    if (!res.ok) {
      throw new Error(`IG container poll HTTP ${res.status}`);
    }
    const data = await res.json();
    const code = String(data.status_code ?? "").toUpperCase();
    if (code === "FINISHED") return data;
    if (code === "ERROR" || code === "EXPIRED") {
      throw new Error(`IG container ${code}: ${data.status || "processing_failed"}`);
    }
    await sleep(3000);
  }
  throw new Error(`IG container ${containerId} timed out after ${Math.round(timeoutMs / 1000)}s`);
}

async function convertPngToJpeg(pngPath) {
  const jpgPath = resolveJpegCarouselOutputPath(pngPath);
  if (/\.jpe?g$/i.test(pngPath)) return pngPath;

  const ffmpegBin = resolveFfmpegPath();
  if (ffmpegBin) {
    try {
      execFileSync(
        ffmpegBin,
        ["-y", "-i", pngPath, "-q:v", "2", "-pix_fmt", "yuvj420p", jpgPath],
        { stdio: ["ignore", "pipe", "pipe"] },
      );
      return jpgPath;
    } catch {
      // Fall through to Playwright JPEG screenshot fallback
    }
  }

  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({
      viewport: { width: 1080, height: 1350 },
      deviceScaleFactor: 1,
    });
    const raw = await readFile(pngPath);
    const dataUri = `data:image/png;base64,${raw.toString("base64")}`;
    await page.setContent(
      `<!doctype html><html><body style="margin:0;overflow:hidden"><img src="${dataUri}" style="width:100vw;height:100vh;object-fit:contain;display:block"/></body></html>`,
      { waitUntil: "load" },
    );
    await page.screenshot({ path: jpgPath, type: "jpeg", quality: 92 });
    await page.close();
  } finally {
    await browser.close();
  }
  return jpgPath;
}

async function uploadJpegToSupabaseStorage(jpgPath, env) {
  const baseUrl = env.SUPABASE_URL?.trim().replace(/\/$/, "");
  const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  const bucket = String(env.SUPABASE_MEDIA_BUCKET || "webora-media").trim();
  if (!baseUrl || !serviceKey) {
    throw new Error(
      "Carousel publishing requires SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY for public JPEG hosting.",
    );
  }
  const fileName = `${Date.now()}-${path.basename(jpgPath)}`;
  const objectPath = `carousels/${encodeURIComponent(fileName)}`;
  const bytes = await readFile(jpgPath);
  const uploadRes = await fetch(
    `${baseUrl}/storage/v1/object/${encodeURIComponent(bucket)}/${objectPath}`,
    {
      method: "POST",
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        "Content-Type": "image/jpeg",
        "x-upsert": "true",
      },
      body: bytes,
      signal: AbortSignal.timeout(20000),
    },
  );
  if (!uploadRes.ok) {
    throw new Error(`Supabase Storage upload HTTP ${uploadRes.status}`);
  }
  return `${baseUrl}/storage/v1/object/public/${encodeURIComponent(bucket)}/${objectPath}`;
}

async function publishIgReelResumable(row, assetPath, meta, options) {
  const quota = await checkIgPublishingQuota(meta);
  if (!quota.allowed) {
    return {
      published: false,
      detail: `Aborted IG Reel: publishing quota reached (${quota.usage}/${quota.total})`,
    };
  }

  let audioId = "";
  if (options.autoAudio) {
    audioId = await lookupIgAudioId(meta, options.audioQuery);
  }

  const caption = `${row.Title}\n\n${row.Hook}`;
  const containerPayload = buildIgReelContainerPayload({
    caption,
    shareToFeed: !options.isTrial,
    audioId,
    isTrial: options.isTrial,
    graduationStrategy: "MANUAL",
  });

  const createRes = await fetch(
    `https://graph.facebook.com/${encodeURIComponent(meta.version)}/${encodeURIComponent(meta.igUserId)}/media`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...containerPayload, access_token: meta.accessToken }),
      signal: AbortSignal.timeout(15000),
    },
  );
  if (!createRes.ok) {
    return {
      published: false,
      detail: `IG resumable container creation HTTP ${createRes.status}`,
    };
  }
  const containerData = await createRes.json();
  const containerId = String(containerData.id ?? "");
  const uploadUri =
    String(containerData.uri ?? "") ||
    `https://rupload.facebook.com/ig-api-upload/${encodeURIComponent(meta.version)}/${encodeURIComponent(containerId)}`;

  const videoBytes = await readFile(assetPath);
  const uploadRes = await fetch(uploadUri, {
    method: "POST",
    headers: {
      Authorization: `OAuth ${meta.accessToken}`,
      offset: "0",
      file_size: String(videoBytes.byteLength),
      "Content-Type": "application/octet-stream",
    },
    body: videoBytes,
    signal: AbortSignal.timeout(90000),
  });
  if (!uploadRes.ok) {
    return {
      published: false,
      detail: `IG binary upload HTTP ${uploadRes.status}`,
    };
  }

  await pollIgContainer(meta, containerId);

  const pubRes = await fetch(
    `https://graph.facebook.com/${encodeURIComponent(meta.version)}/${encodeURIComponent(meta.igUserId)}/media_publish`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        creation_id: containerId,
        access_token: meta.accessToken,
      }),
      signal: AbortSignal.timeout(15000),
    },
  );
  if (!pubRes.ok) {
    return { published: false, detail: `IG media_publish HTTP ${pubRes.status}` };
  }
  const pubData = await pubRes.json();
  const postId = String(pubData.id ?? "");
  return {
    published: true,
    externalPostId: postId,
    publishedUrl: postId ? `https://www.instagram.com/webora.web.design/` : "",
    detail: `Published IG Reel (${meta.version}${options.isTrial ? ", trial" : ""}${audioId ? ", audio_id attached" : ", baked audio"})`,
  };
}

async function publishIgCarousel(row, assetPath, meta, env) {
  const quota = await checkIgPublishingQuota(meta);
  if (!quota.allowed) {
    return {
      published: false,
      detail: `Aborted IG Carousel: publishing quota reached (${quota.usage}/${quota.total})`,
    };
  }

  const folder = assetPath.endsWith(".png") || assetPath.endsWith(".jpg")
    ? path.dirname(assetPath)
    : assetPath;
  const slideFiles = (await readdir(folder))
    .filter((name) => /^slide-\d+\.(png|jpe?g|webp)$/i.test(name))
    .sort()
    .map((name) => path.join(folder, name));

  if (slideFiles.length < 2) {
    return {
      published: false,
      detail: `IG Carousel requires at least 2 slide images in ${folder}`,
    };
  }

  const childIds = [];
  for (const slide of slideFiles.slice(0, 10)) {
    const jpgPath = await convertPngToJpeg(slide);
    const publicUrl = await uploadJpegToSupabaseStorage(jpgPath, env);
    const childRes = await fetch(
      `https://graph.facebook.com/${encodeURIComponent(meta.version)}/${encodeURIComponent(meta.igUserId)}/media`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          image_url: publicUrl,
          is_carousel_item: true,
          access_token: meta.accessToken,
        }),
        signal: AbortSignal.timeout(15000),
      },
    );
    if (!childRes.ok) {
      return {
        published: false,
        detail: `IG carousel child HTTP ${childRes.status}`,
      };
    }
    const childData = await childRes.json();
    childIds.push(String(childData.id ?? ""));
  }

  const parentRes = await fetch(
    `https://graph.facebook.com/${encodeURIComponent(meta.version)}/${encodeURIComponent(meta.igUserId)}/media`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        media_type: "CAROUSEL",
        children: childIds,
        caption: `${row.Title}\n\n${row.Hook}`,
        access_token: meta.accessToken,
      }),
      signal: AbortSignal.timeout(15000),
    },
  );
  if (!parentRes.ok) {
    return {
      published: false,
      detail: `IG carousel parent HTTP ${parentRes.status}`,
    };
  }
  const parentData = await parentRes.json();
  const parentId = String(parentData.id ?? "");
  await pollIgContainer(meta, parentId);

  const pubRes = await fetch(
    `https://graph.facebook.com/${encodeURIComponent(meta.version)}/${encodeURIComponent(meta.igUserId)}/media_publish`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        creation_id: parentId,
        access_token: meta.accessToken,
      }),
      signal: AbortSignal.timeout(15000),
    },
  );
  if (!pubRes.ok) {
    return {
      published: false,
      detail: `IG carousel publish HTTP ${pubRes.status}`,
    };
  }
  const pubData = await pubRes.json();
  return {
    published: true,
    externalPostId: String(pubData.id ?? ""),
    publishedUrl: "https://www.instagram.com/webora.web.design/",
    detail: `Published IG Carousel (${childIds.length} JPEG slides via ${meta.version})`,
  };
}

async function publishFacebookReel(row, assetPath, meta) {
  const startRes = await fetch(
    `https://graph.facebook.com/${encodeURIComponent(meta.version)}/${encodeURIComponent(meta.pageId)}/video_reels`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        upload_phase: "start",
        access_token: meta.accessToken,
      }),
      signal: AbortSignal.timeout(15000),
    },
  );
  if (!startRes.ok) {
    return {
      published: false,
      detail: `Facebook Reel start HTTP ${startRes.status}`,
    };
  }
  const startData = await startRes.json();
  const videoId = String(startData.video_id ?? "");
  const uploadUrl =
    String(startData.upload_url ?? "") ||
    `https://rupload.facebook.com/video-upload/${encodeURIComponent(meta.version)}/${encodeURIComponent(videoId)}`;

  const videoBytes = await readFile(assetPath);
  const uploadRes = await fetch(uploadUrl, {
    method: "POST",
    headers: {
      Authorization: `OAuth ${meta.accessToken}`,
      offset: "0",
      file_size: String(videoBytes.byteLength),
      "Content-Type": "application/octet-stream",
    },
    body: videoBytes,
    signal: AbortSignal.timeout(90000),
  });
  if (!uploadRes.ok) {
    return {
      published: false,
      detail: `Facebook Reel upload HTTP ${uploadRes.status}`,
    };
  }

  const finishRes = await fetch(
    `https://graph.facebook.com/${encodeURIComponent(meta.version)}/${encodeURIComponent(meta.pageId)}/video_reels`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        upload_phase: "finish",
        video_id: videoId,
        video_state: "PUBLISHED",
        description: `${row.Title}\n\n${row.Hook}`,
        access_token: meta.accessToken,
      }),
      signal: AbortSignal.timeout(15000),
    },
  );
  if (!finishRes.ok) {
    return {
      published: false,
      detail: `Facebook Reel finish HTTP ${finishRes.status}`,
    };
  }
  return {
    published: true,
    externalPostId: videoId,
    publishedUrl: videoId ? `https://www.facebook.com/reel/${videoId}` : "",
    detail: `Published Facebook Page Reel (${meta.version})`,
  };
}

async function publishToYoutubeShorts(row, assetPath, env, options) {
  const accessToken = await resolveYoutubeAccessToken(env);
  const videoBytes = await readFile(assetPath);
  const metadata = buildYoutubeShortMetadata({
    title: String(row.Title ?? "Webora Short"),
    description: `${row.Hook}\n\nhttps://webora.design`,
    tags: ["webdesign", "webora", "businesswebsite"],
    privacyStatus: options.ytPrivacy,
    publishAt: options.publishAt,
  });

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
    signal: AbortSignal.timeout(90000),
  });
  if (!uploadRes.ok) {
    return {
      published: false,
      detail: `YouTube media upload HTTP ${uploadRes.status}`,
    };
  }
  const uploaded = await uploadRes.json();
  const videoId = String(uploaded.id ?? "");
  return {
    published: true,
    externalPostId: videoId,
    publishedUrl: videoId ? `https://youtube.com/shorts/${videoId}` : "",
    detail: `Uploaded YouTube Short (privacy=${metadata.status.privacyStatus})`,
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
      action: entry.mode === "LIVE" ? "publish_attempt" : "dry_run_gate_check",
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

function matchesPlatformFilter(channel, platformFilter) {
  const ch = String(channel ?? "").toUpperCase();
  if (platformFilter === "all") return true;
  if (platformFilter === "instagram") return ch === "INSTAGRAM";
  if (platformFilter === "facebook") return ch === "FACEBOOK";
  if (platformFilter === "youtube") return ch === "YOUTUBE_SHORTS";
  return false;
}

async function main() {
  const dateStr = getArg("--date", todayIstDateString());
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    throw new Error(`Invalid --date "${dateStr}". Expected YYYY-MM-DD.`);
  }
  const platformFilter = String(getArg("--platform", "all")).toLowerCase();
  if (!["instagram", "facebook", "youtube", "all"].includes(platformFilter)) {
    throw new Error(
      `Invalid --platform "${platformFilter}". Expected instagram, facebook, youtube, or all.`,
    );
  }
  const ytPrivacy = String(getArg("--yt-privacy", "private")).toLowerCase();
  const publishAt = getArg("--publish-at", "");
  const autoAudio = hasFlag("--auto-audio");
  const audioQuery = getArg("--audio-query", "");
  const isTrial = hasFlag("--trial");
  const executeLive =
    (hasFlag("--live") || hasFlag("--execute")) && !hasFlag("--dry-run");
  const checkAll = hasFlag("--all");
  const mode = executeLive ? "LIVE" : "DRY_RUN";

  if (!existsSync(CALENDAR_PATH)) {
    throw new Error(`Content calendar CSV not found: ${CALENDAR_PATH}`);
  }
  await mkdir(REPORTS_DIR, { recursive: true });

  const env = loadLocalEnv(path.join(REPO_ROOT, ".env.local"));
  const meta = resolveMetaCreds(env);
  const yt = resolveYoutubeCreds(env);
  const tokenHints = formatMetaTokenHint(env);

  console.log(
    `Social publisher [${mode}] · platform=${platformFilter} · graph=${tokenHints.graphVersion} · ig_creds=${tokenHints.hasIgUserId && tokenHints.hasMetaToken} · fb_creds=${tokenHints.hasMetaPageId && tokenHints.hasMetaToken} · storage=${tokenHints.hasSupabaseStorage} · yt_creds=${tokenHints.hasYoutubeOauth} · auto_audio=${autoAudio} · trial=${isTrial} · yt_privacy=${ytPrivacy}`,
  );

  const calendarRows = parseCsv(await readFile(CALENDAR_PATH, "utf8"));
  const remoteRows = await fetchRemoteContentQueue(env, dateStr, checkAll);
  const localTargets = (checkAll
    ? calendarRows
    : calendarRows.filter((row) => row.Date === dateStr)
  ).filter((row) => matchesPlatformFilter(row.Channel, platformFilter));
  const remoteTargets = remoteRows.filter((row) =>
    matchesPlatformFilter(row.Channel, platformFilter),
  );
  const targetRows = [...localTargets, ...remoteTargets];

  const auditEntries = [];
  let calendarDirty = false;
  const options = { autoAudio, audioQuery, isTrial, ytPrivacy, publishAt };

  for (const row of targetRows) {
    const resolvedAsset = resolveAssetPath(row.Asset_Path);
    const assetExists = Boolean(resolvedAsset && existsSync(resolvedAsset));
    const channel = String(row.Channel ?? "").toUpperCase();
    const hasMetaCreds = channel === "FACEBOOK" ? meta.fbReady : meta.igReady;
    const readiness = evaluatePublishReadiness(row, {
      assetExists,
      hasMetaCreds,
      hasYoutubeCreds: yt.ready,
    });

    let published = false;
    let externalPostId = "";
    let publishedUrl = "";
    let executionDetail =
      mode === "DRY_RUN"
        ? `Dry-run mode active (auto_audio=${autoAudio}, trial=${isTrial}, yt_privacy=${ytPrivacy}; zero external API calls)`
        : readiness.reason;

    if (mode === "LIVE" && readiness.ready) {
      try {
        let res = { published: false, externalPostId: "", publishedUrl: "", detail: "" };
        if (channel === "INSTAGRAM") {
          const isReel = /REEL|VIDEO|SHORT/i.test(String(row.Format ?? ""));
          res = isReel
            ? await publishIgReelResumable(row, resolvedAsset, meta, options)
            : await publishIgCarousel(row, resolvedAsset, meta, env);
        } else if (channel === "FACEBOOK") {
          res = await publishFacebookReel(row, resolvedAsset, meta);
        } else if (channel === "YOUTUBE_SHORTS") {
          res = await publishToYoutubeShorts(row, resolvedAsset, env, options);
        }
        published = Boolean(res.published);
        externalPostId = res.externalPostId || "";
        publishedUrl = res.publishedUrl || "";
        executionDetail = res.detail || "";

        if (published && !String(row.Day).startsWith("DB:")) {
          const match = calendarRows.find(
            (r) => r.Day === row.Day && r.Date === row.Date,
          );
          if (match) {
            match.Status = "PUBLISHED";
            match.Published_URL = publishedUrl;
            calendarDirty = true;
          }
        }
      } catch (error) {
        executionDetail = `Publish error: ${error instanceof Error ? error.message : String(error)}`;
      }
    }

    auditEntries.push({
      timestamp: new Date().toISOString(),
      dateStr,
      mode,
      platformFilter,
      graphVersion: tokenHints.graphVersion,
      day: row.Day,
      channel: row.Channel,
      format: row.Format,
      title: row.Title,
      autoAudio,
      isTrial,
      ytPrivacy,
      ready: readiness.ready,
      reason: readiness.reason,
      published,
      externalPostId,
      publishedUrl,
      executionDetail,
    });
  }

  if (calendarDirty) {
    await writeFile(
      CALENDAR_PATH,
      stringifyCsv(calendarRows, CALENDAR_COLUMNS),
      "utf8",
    );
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
      `  - Day ${entry.day} (${entry.channel} · ${entry.format}): ${entry.ready ? "READY" : "BLOCKED"} — ${entry.reason}`,
    );
  }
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
