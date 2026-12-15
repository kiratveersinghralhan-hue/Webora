import { readFile, writeFile, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadLocalEnv, scoreRedditPost } from "./ops-core.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "../..");
const MARKETING_ROOT = path.resolve(REPO_ROOT, "../marketing");
const COMMUNITY_DIR = path.join(MARKETING_ROOT, "community");
const QUEUE_JSON_PATH = path.join(COMMUNITY_DIR, "reddit-queue.json");

const DEFAULT_SUBREDDITS = [
  "smallbusiness",
  "Entrepreneur",
  "IndianStartups",
  "webdesign",
  "ecommerce",
];

const OFFLINE_SAMPLE_POSTS = [
  {
    id: "sample_t3_conv01",
    subreddit: "IndianStartups",
    title: "Getting 400 clicks/week to our D2C landing page but zero enquiries — feedback?",
    selftext:
      "We launched a custom home-decor studio in Bengaluru last month. Meta ads bring traffic, yet visitors bounce within 8 seconds on mobile without filling our contact page. What should we fix above the fold?",
    author: "example_founder_blr",
    url: "https://www.reddit.com/r/IndianStartups/comments/sample_t3_conv01/",
    locked: false,
    over_18: false,
  },
  {
    id: "sample_t3_speed02",
    subreddit: "smallbusiness",
    title: "Our WordPress clinic website takes 7 seconds on mobile — worth a redesign?",
    selftext:
      "Patients tell us our mobile page jumps around and the appointment button doesn't work cleanly on iPhones. Looking for advice on keeping our Google rankings while redesigning.",
    author: "example_clinic_owner",
    url: "https://www.reddit.com/r/smallbusiness/comments/sample_t3_speed02/",
    locked: false,
    over_18: false,
  },
  {
    id: "sample_t3_store03",
    subreddit: "ecommerce",
    title: "Need website critique for our B2B spare parts online catalogue",
    selftext:
      "Struggling to turn wholesale visitors into WhatsApp quote requests on our product catalogue website. Any feedback on structure and trust signals?",
    author: "example_parts_b2b",
    url: "https://www.reddit.com/r/ecommerce/comments/sample_t3_store03/",
    locked: false,
    over_18: false,
  },
  {
    id: "sample_t3_spam04",
    subreddit: "webdesign",
    title: "[For Hire] We build websites for startups — DM me for cheap packages",
    selftext: "My web design agency builds landing pages starting today.",
    author: "vendor_spam_account",
    url: "https://www.reddit.com/r/webdesign/comments/sample_t3_spam04/",
    locked: false,
    over_18: false,
  },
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

async function fetchSubredditPosts(subreddit) {
  const endpoint = `https://www.reddit.com/r/${encodeURIComponent(subreddit)}/new.json?limit=15`;
  try {
    const response = await fetch(endpoint, {
      method: "GET",
      headers: {
        "User-Agent": "WeboraCommunityScout/1.0 (+https://webora.design)",
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) {
      return { posts: [], warning: `r/${subreddit} returned HTTP ${response.status}` };
    }
    const payload = await response.json();
    const children = Array.isArray(payload?.data?.children)
      ? payload.data.children
      : [];
    const posts = children
      .map((item) => item?.data)
      .filter(Boolean)
      .map((data) => ({
        id: String(data.id ?? ""),
        subreddit: String(data.subreddit ?? subreddit),
        title: String(data.title ?? ""),
        selftext: String(data.selftext ?? ""),
        author: String(data.author ?? ""),
        url: data.permalink
          ? `https://www.reddit.com${data.permalink}`
          : String(data.url ?? ""),
        locked: Boolean(data.locked),
        over_18: Boolean(data.over_18),
        removed_by_category: data.removed_by_category ?? null,
        created_utc: Number(data.created_utc ?? 0),
      }));
    return { posts, warning: "" };
  } catch (error) {
    return {
      posts: [],
      warning: `r/${subreddit} unreachable (${error instanceof Error ? error.message : "fetch_failed"})`,
    };
  }
}

function formatReviewMarkdown(dateStr, queueItems, modeLabel, warnings) {
  const pending = queueItems.filter((item) => !item.human_approved);
  const lines = [
    `# WEBORA — REDDIT COMMUNITY REVIEW QUEUE (${dateStr})`,
    "",
    `> **Safety Gate:** All reply drafts are strictly zero-link, value-first educational responses initialized with \`human_approved = false\`. Nothing is posted automatically.`,
    "",
    `- **Run Mode:** \`${modeLabel}\``,
    `- **Total Qualified Discussions in Queue:** **${queueItems.length}** (**${pending.length}** awaiting founder review)`,
    ...(warnings.length > 0
      ? [`- **Network Warnings:** ${warnings.join(" | ")}`]
      : []),
    "",
    "---",
    "",
  ];

  if (queueItems.length === 0) {
    lines.push("No matching high-intent website/conversion discussions queued.");
  } else {
    for (const item of queueItems) {
      lines.push(
        `## [r/${item.subreddit}] ${item.title}`,
        "",
        `- **Post ID:** \`${item.id}\` | **Relevance Score:** **${item.relevance_score}/100** | **Category:** \`${item.pain_category}\``,
        `- **Human Approved:** \`${Boolean(item.human_approved)}\``,
        ...(item.url ? [`- **Thread URL:** ${item.url}`] : []),
        "",
        "### Suggested Non-Promotional Reply Draft",
        "",
        "```text",
        item.reply_draft,
        "```",
        "",
      );
    }
  }

  return `${lines.join("\n")}\n`;
}

async function logScoutToSupabase(env, modeLabel, queuedCount) {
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
        workflow_name: "reddit-scout",
        action: "community_scan",
        entity_type: "reddit_queue",
        status: "SUCCESS",
        details: { mode: modeLabel, queued_items: queuedCount },
      }),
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
  const offlineSample = hasFlag("--offline-sample");
  const subreddits = getArg("--subreddits", DEFAULT_SUBREDDITS.join(","))
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  await mkdir(COMMUNITY_DIR, { recursive: true });
  const env = loadLocalEnv(path.join(REPO_ROOT, ".env.local"));

  const existingQueue = existsSync(QUEUE_JSON_PATH)
    ? JSON.parse(await readFile(QUEUE_JSON_PATH, "utf8"))
    : [];
  const queueMap = new Map(
    existingQueue
      .filter((item) => item && item.id)
      .map((item) => [String(item.id), item]),
  );

  let rawPosts = [];
  const warnings = [];
  const modeLabel = offlineSample ? "OFFLINE_SAMPLE" : "LIVE_REDDIT_JSON";

  if (offlineSample) {
    rawPosts = OFFLINE_SAMPLE_POSTS;
  } else {
    for (let i = 0; i < subreddits.length; i++) {
      if (i > 0) await sleep(2000);
      const { posts, warning } = await fetchSubredditPosts(subreddits[i]);
      if (warning) warnings.push(warning);
      rawPosts.push(...posts);
    }
  }

  const nowIso = new Date().toISOString();
  let addedOrUpdated = 0;

  for (const post of rawPosts) {
    const scored = scoreRedditPost(post);
    if (scored.skip) continue;

    const id = String(post.id || `${post.subreddit}-${Date.now()}`);
    const prev = queueMap.get(id);
    queueMap.set(id, {
      ...post,
      ...scored,
      id,
      discovered_at: prev?.discovered_at || nowIso,
      reply_draft: prev?.human_approved ? prev.reply_draft : scored.reply_draft,
      human_approved: Boolean(prev?.human_approved),
    });
    addedOrUpdated++;
  }

  const mergedQueue = [...queueMap.values()].sort(
    (a, b) => Number(b.relevance_score ?? 0) - Number(a.relevance_score ?? 0),
  );

  const reviewMdPath = path.join(COMMUNITY_DIR, `REDDIT-REVIEW-${dateStr}.md`);
  await writeFile(
    QUEUE_JSON_PATH,
    `${JSON.stringify(mergedQueue, null, 2)}\n`,
    "utf8",
  );
  await writeFile(
    reviewMdPath,
    formatReviewMarkdown(dateStr, mergedQueue, modeLabel, warnings),
    "utf8",
  );

  const syncStatus = await logScoutToSupabase(
    env,
    modeLabel,
    mergedQueue.length,
  );
  console.log(
    `Reddit scout (${modeLabel}) evaluated ${rawPosts.length} post(s), matched ${addedOrUpdated}, total queue ${mergedQueue.length} -> ${reviewMdPath} [${syncStatus}].`,
  );
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
