import { readFile, writeFile, mkdir, stat } from "node:fs/promises";
import { existsSync, readdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "../..");
const PUBLIC_DIR = path.join(REPO_ROOT, "public");
const MARKETING_ROOT = path.resolve(REPO_ROOT, "../marketing");

const CAROUSEL_DIR = path.join(
  MARKETING_ROOT,
  "carousels",
  "carousel-01-60min-preview",
);
const REEL_DIR = path.join(MARKETING_ROOT, "reels", "reel-01-60min-preview");
const REEL_MP4_PATH = path.join(
  MARKETING_ROOT,
  "reels",
  "reel-01-60min-preview.mp4",
);
const REEL_WITH_INTRO_MP4_PATH = path.join(
  MARKETING_ROOT,
  "reels",
  "reel-01-60min-preview-with-intro.mp4",
);
export const DEFAULT_INTRO_PATH =
  "D:\\Development\\Webora\\marketing\\brand-assets\\webora-intro.mp4";

/**
 * Parse intro CLI options (--intro <path>, --no-intro, --intro-position start|end)
 * with graceful fallback when the intro file does not exist on disk.
 */
export function resolveIntroOptions(
  argv = [],
  { defaultIntroPath = DEFAULT_INTRO_PATH, fileExists = existsSync } = {},
) {
  if (argv.includes("--no-intro")) {
    return {
      enabled: false,
      introPath: "",
      position: "start",
      missingReason: "disabled_by_flag",
    };
  }

  const posIdx = argv.indexOf("--intro-position");
  const rawPosition =
    posIdx !== -1 && argv[posIdx + 1]
      ? String(argv[posIdx + 1]).trim().toLowerCase()
      : "start";
  if (rawPosition !== "start" && rawPosition !== "end") {
    throw new Error(
      `Invalid --intro-position "${rawPosition}". Expected "start" or "end".`,
    );
  }

  const introIdx = argv.indexOf("--intro");
  const rawIntro =
    introIdx !== -1 && argv[introIdx + 1]
      ? path.resolve(String(argv[introIdx + 1]).trim())
      : defaultIntroPath;

  if (!fileExists(rawIntro)) {
    return {
      enabled: false,
      introPath: rawIntro,
      position: rawPosition,
      missingReason: `intro_not_found:${rawIntro}`,
    };
  }

  return {
    enabled: true,
    introPath: rawIntro,
    position: rawPosition,
    missingReason: "",
  };
}

function mediaHasAudioStream(ffmpegBin, filePath) {
  try {
    execFileSync(ffmpegBin, ["-hide_banner", "-i", filePath], {
      stdio: ["ignore", "pipe", "pipe"],
      encoding: "utf8",
    });
    return false;
  } catch (error) {
    const stderr =
      error && typeof error === "object" && "stderr" in error
        ? String(error.stderr)
        : "";
    return /Stream #\d+:\d+.*Audio:/i.test(stderr);
  }
}

function concatIntroWithReel(
  ffmpegBin,
  { introPath, bodyPath, outputPath, position = "start" },
) {
  const introHasAudio = mediaHasAudioStream(ffmpegBin, introPath);
  const bodyHasAudio = mediaHasAudioStream(ffmpegBin, bodyPath);

  const inputs = ["-i", introPath, "-i", bodyPath];
  const filterParts = [
    "[0:v]scale=1080:1920:force_original_aspect_ratio=decrease,pad=1080:1920:(ow-iw)/2:(oh-ih)/2,fps=30,format=yuv420p,setsar=1[v_intro]",
    "[1:v]scale=1080:1920:force_original_aspect_ratio=decrease,pad=1080:1920:(ow-iw)/2:(oh-ih)/2,fps=30,format=yuv420p,setsar=1[v_body]",
  ];

  let nextInputIdx = 2;
  if (introHasAudio) {
    filterParts.push(
      "[0:a]aresample=48000,aformat=channel_layouts=stereo[a_intro]",
    );
  } else {
    inputs.push(
      "-f",
      "lavfi",
      "-t",
      "10",
      "-i",
      "anullsrc=channel_layout=stereo:sample_rate=48000",
    );
    filterParts.push(
      `[${nextInputIdx}:a]aresample=48000,aformat=channel_layouts=stereo[a_intro]`,
    );
    nextInputIdx++;
  }

  if (bodyHasAudio) {
    filterParts.push(
      "[1:a]aresample=48000,aformat=channel_layouts=stereo[a_body]",
    );
  } else {
    inputs.push(
      "-f",
      "lavfi",
      "-t",
      "24.5",
      "-i",
      "anullsrc=channel_layout=stereo:sample_rate=48000",
    );
    filterParts.push(
      `[${nextInputIdx}:a]aresample=48000,aformat=channel_layouts=stereo[a_body]`,
    );
  }

  filterParts.push(
    position === "end"
      ? "[v_body][a_body][v_intro][a_intro]concat=n=2:v=1:a=1[outv][outa]"
      : "[v_intro][a_intro][v_body][a_body]concat=n=2:v=1:a=1[outv][outa]",
  );

  const encoders = ["libx264", "h264_mf", "h264_nvenc", "mpeg4"];
  let lastStderr = "";
  for (const encoder of encoders) {
    const args = [
      "-y",
      ...inputs,
      "-filter_complex",
      filterParts.join(";"),
      "-map",
      "[outv]",
      "-map",
      "[outa]",
      "-c:v",
      encoder,
      "-pix_fmt",
      "yuv420p",
      ...(encoder === "mpeg4" ? ["-q:v", "4"] : []),
      "-r",
      "30",
      "-c:a",
      "aac",
      "-b:a",
      "128k",
      "-ar",
      "48000",
      "-ac",
      "2",
      "-movflags",
      "+faststart",
      outputPath,
    ];
    try {
      execFileSync(ffmpegBin, args, { stdio: ["ignore", "pipe", "pipe"] });
      return { ok: true, encoder, stderr: "" };
    } catch (error) {
      lastStderr =
        error && typeof error === "object" && "stderr" in error
          ? String(error.stderr)
          : error instanceof Error
            ? error.message
            : String(error);
    }
  }
  return { ok: false, encoder: "", stderr: lastStderr };
}

async function toDataUri(filePath, mimeType) {
  const bytes = await readFile(filePath);
  return `data:${mimeType};base64,${bytes.toString("base64")}`;
}

/**
 * Locate an existing ffmpeg binary across FFMPEG_PATH, PATH, and standard
 * Windows installation directories (including CapCut's bundled ffmpeg).
 */
export function resolveFfmpegPath({
  env = process.env,
  extraDirs = [],
  skipSystemSearch = false,
} = {}) {
  const explicit = env?.FFMPEG_PATH?.trim();
  if (explicit && existsSync(explicit)) return explicit;

  if (skipSystemSearch) return "";

  try {
    const out = execFileSync(
      process.platform === "win32" ? "where.exe" : "which",
      ["ffmpeg"],
      { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
    );
    const first = out.split(/\r?\n/).find((line) => line.trim());
    if (first && existsSync(first.trim())) return first.trim();
  } catch {
    // Continue to known installation directories
  }

  const candidates = [];
  for (const dir of extraDirs) {
    if (dir) {
      candidates.push(path.join(dir, process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg"));
    }
  }

  const localAppData = env?.LOCALAPPDATA || "";
  if (localAppData) {
    const capCutApps = path.join(localAppData, "CapCut", "Apps");
    if (existsSync(capCutApps)) {
      try {
        const versions = readdirSync(capCutApps)
          .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
        for (const ver of versions) {
          candidates.push(path.join(capCutApps, ver, "ffmpeg.exe"));
        }
      } catch {
        // Ignore unreadable directory
      }
    }
    candidates.push(path.join(localAppData, "Microsoft", "WinGet", "Links", "ffmpeg.exe"));
  }

  candidates.push(
    "C:\\ffmpeg\\bin\\ffmpeg.exe",
    "C:\\ffmpeg\\ffmpeg.exe",
    "C:\\ProgramData\\chocolatey\\bin\\ffmpeg.exe",
  );

  for (const candidate of candidates) {
    if (candidate && existsSync(candidate)) return candidate;
  }

  return "";
}

function buildFontFaceCss(assets) {
  return `
    @font-face {
      font-family: "Space Grotesk";
      src: url("${assets.fontSpaceGrotesk}") format("woff2");
      font-weight: 300 700;
      font-display: block;
    }
    @font-face {
      font-family: "DM Sans";
      src: url("${assets.fontDmSans}") format("woff2");
      font-weight: 300 700;
      font-display: block;
    }
  `;
}

function baseStyle(width, height, assets, dark = false) {
  return `
    ${buildFontFaceCss(assets)}
    :root {
      --paper: #efebe3;
      --plinth: #f8f5ef;
      --deep: #e4ded2;
      --ink: #14130f;
      --muted: #5c584f;
      --signal: #b3321a;
      --highlight: #e0694d;
      --rule: rgba(20, 19, 15, 0.16);
      --rule-dark: rgba(239, 235, 227, 0.2);
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body {
      width: ${width}px;
      height: ${height}px;
      overflow: hidden;
      background: ${dark ? "var(--ink)" : "var(--paper)"};
      color: ${dark ? "var(--paper)" : "var(--ink)"};
      font-family: "DM Sans", sans-serif;
      -webkit-font-smoothing: antialiased;
    }
    .canvas {
      position: relative;
      width: ${width}px;
      height: ${height}px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      padding: ${height > 1500 ? "230px 76px 330px" : "68px 72px 62px"};
      background: ${dark ? "var(--ink)" : "var(--paper)"};
    }
    .top-bar {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding-bottom: 24px;
      border-bottom: 1.5px solid ${dark ? "var(--rule-dark)" : "var(--rule)"};
    }
    .wordmark {
      height: 36px;
      width: auto;
      display: block;
    }
    .eyebrow {
      font-family: "Space Grotesk", sans-serif;
      font-size: 20px;
      font-weight: 600;
      letter-spacing: 0.12em;
      text-transform: uppercase;
      color: ${dark ? "var(--highlight)" : "var(--signal)"};
    }
    .meta-tag {
      font-family: "Space Grotesk", sans-serif;
      font-size: 18px;
      font-weight: 500;
      letter-spacing: 0.1em;
      text-transform: uppercase;
      color: ${dark ? "rgba(239, 235, 227, 0.72)" : "var(--muted)"};
    }
    .body-area {
      flex: 1;
      display: flex;
      flex-direction: column;
      justify-content: center;
      gap: 36px;
      padding: 28px 0;
    }
    h1 {
      font-family: "Space Grotesk", sans-serif;
      font-weight: 600;
      letter-spacing: -0.04em;
      line-height: 1.04;
    }
    .subline {
      font-size: 32px;
      line-height: 1.42;
      color: ${dark ? "rgba(239, 235, 227, 0.84)" : "var(--muted)"};
      max-width: 880px;
    }
    .footer-bar {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding-top: 22px;
      border-top: 1.5px solid ${dark ? "var(--rule-dark)" : "var(--rule)"};
      font-family: "Space Grotesk", sans-serif;
      font-size: 20px;
      font-weight: 500;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: ${dark ? "rgba(239, 235, 227, 0.72)" : "var(--muted)"};
    }
    .pill {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      background: var(--signal);
      color: #f8f5ef;
      font-family: "Space Grotesk", sans-serif;
      font-weight: 600;
      border-radius: 999px;
      padding: 22px 38px;
      font-size: 25px;
      letter-spacing: -0.01em;
    }
    .accent-bar {
      width: 96px;
      height: 6px;
      background: var(--signal);
    }
  `;
}

function buildCarouselSlides(assets) {
  return [
    {
      name: "slide-01.png",
      html: `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>
        ${baseStyle(1080, 1350, assets, false)}
        h1 { font-size: 76px; }
        .highlight { color: var(--signal); }
      </style></head><body><div class="canvas">
        <div class="top-bar">
          <img class="wordmark" src="${assets.wordmarkDark}" alt="WEBORA" />
          <span class="meta-tag">WEBORA · 60-MIN SPRINT</span>
        </div>
        <div class="body-area">
          <div class="accent-bar"></div>
          <div class="eyebrow">WEBORA · 60-MIN SPRINT</div>
          <h1>Most agencies pitch PDFs for 6 weeks.<br/><span class="highlight">We show a live preview in 60 minutes.</span></h1>
          <p class="subline">Strategy, design, and development for businesses ready for a stronger online presence.</p>
        </div>
        <div class="footer-bar">
          <span>webora.design</span>
          <span style="color:var(--ink);font-weight:700">01 / 06 · Swipe &rarr;</span>
        </div>
      </div></body></html>`,
    },
    {
      name: "slide-02.png",
      html: `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>
        ${baseStyle(1080, 1350, assets, false)}
        h1 { font-size: 74px; }
        .list { display: flex; flex-direction: column; margin-top: 10px; }
        .item {
          display: flex;
          gap: 24px;
          align-items: baseline;
          padding: 28px 0;
          border-top: 1.5px solid var(--rule);
          font-size: 32px;
          line-height: 1.3;
          font-weight: 500;
        }
        .item:last-child { border-bottom: 1.5px solid var(--rule); }
        .num { font-family: "Space Grotesk", sans-serif; color: var(--signal); font-weight: 700; font-size: 24px; min-width: 48px; }
        .callout {
          margin-top: 18px;
          border-left: 7px solid var(--signal);
          background: var(--plinth);
          padding: 28px 34px;
          font-family: "Space Grotesk", sans-serif;
          font-size: 30px;
          font-weight: 600;
          line-height: 1.3;
        }
      </style></head><body><div class="canvas">
        <div class="top-bar">
          <img class="wordmark" src="${assets.wordmarkDark}" alt="WEBORA" />
          <span class="meta-tag">THE PROBLEM</span>
        </div>
        <div class="body-area">
          <div class="eyebrow">01 — THE OLD WAY</div>
          <h1>Paying upfront just to guess.</h1>
          <div class="list">
            <div class="item"><span class="num">01</span><span>Weeks of calls before seeing a single screen</span></div>
            <div class="item"><span class="num">02</span><span>Cookie-cutter templates that look like every competitor</span></div>
            <div class="item"><span class="num">03</span><span>Slow mobile pages with buried WhatsApp and booking buttons</span></div>
          </div>
          <div class="callout">Result: visitors leave in seconds without ever messaging you.</div>
        </div>
        <div class="footer-bar">
          <span>webora.design</span>
          <span>02 / 06 · Swipe &rarr;</span>
        </div>
      </div></body></html>`,
    },
    {
      name: "slide-03.png",
      html: `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>
        ${baseStyle(1080, 1350, assets, false)}
        h1 { font-size: 66px; }
        .grid {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 24px;
          margin-top: 10px;
        }
        .card {
          background: var(--plinth);
          border: 1.5px solid var(--rule);
          border-radius: 10px;
          padding: 36px 32px;
          min-height: 250px;
          display: flex;
          flex-direction: column;
          justify-content: space-between;
        }
        .c-num {
          font-family: "Space Grotesk", sans-serif;
          font-size: 22px;
          font-weight: 700;
          color: var(--signal);
          letter-spacing: 0.08em;
        }
        .c-title {
          font-family: "Space Grotesk", sans-serif;
          font-size: 38px;
          font-weight: 600;
          letter-spacing: -0.03em;
          margin: 18px 0 10px;
        }
        .c-desc {
          font-size: 23px;
          line-height: 1.4;
          color: var(--muted);
        }
      </style></head><body><div class="canvas">
        <div class="top-bar">
          <img class="wordmark" src="${assets.wordmarkDark}" alt="WEBORA" />
          <span class="meta-tag">FRAMEWORK</span>
        </div>
        <div class="body-area">
          <div class="eyebrow">02 — YOUR WEBSITE = PART OF YOUR SALES PROCESS</div>
          <h1>Every homepage answers 4 things fast.</h1>
          <div class="grid">
            <div class="card">
              <div class="c-num">01</div>
              <div>
                <div class="c-title">Clear Offer</div>
                <div class="c-desc">What you sell in plain words inside the first 3 seconds.</div>
              </div>
            </div>
            <div class="card">
              <div class="c-num">02</div>
              <div>
                <div class="c-title">Right Audience</div>
                <div class="c-desc">Who it is built for, your city or market, and why it fits.</div>
              </div>
            </div>
            <div class="card">
              <div class="c-num">03</div>
              <div>
                <div class="c-title">Real Proof</div>
                <div class="c-desc">Actual client builds, photos, and transparent scope details.</div>
              </div>
            </div>
            <div class="card">
              <div class="c-num">04</div>
              <div>
                <div class="c-title">One Next Step</div>
                <div class="c-desc">WhatsApp, booking, or quick brief visible on mobile.</div>
              </div>
            </div>
          </div>
        </div>
        <div class="footer-bar">
          <span>webora.design</span>
          <span>03 / 06 · Swipe &rarr;</span>
        </div>
      </div></body></html>`,
    },
    {
      name: "slide-04.png",
      html: `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>
        ${baseStyle(1080, 1350, assets, false)}
        h1 { font-size: 64px; }
        .shots {
          display: flex;
          flex-direction: column;
          gap: 24px;
          margin-top: 6px;
        }
        .frame {
          background: var(--plinth);
          border: 1.5px solid var(--rule);
          border-radius: 10px;
          overflow: hidden;
          display: flex;
          flex-direction: row;
          align-items: stretch;
        }
        .frame-media {
          width: 60%;
          flex-shrink: 0;
          display: flex;
          flex-direction: column;
          border-right: 1px solid var(--rule);
        }
        .chrome {
          display: flex;
          align-items: center;
          gap: 7px;
          padding: 10px 14px;
          border-bottom: 1px solid var(--rule);
          background: var(--deep);
        }
        .dot { width: 9px; height: 9px; border-radius: 50%; background: rgba(20,19,15,0.22); }
        .dot.r { background: var(--signal); }
        .url-bar {
          margin-left: 6px;
          font-family: "Space Grotesk", sans-serif;
          font-size: 13px;
          color: var(--muted);
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .shot-img {
          width: 100%;
          aspect-ratio: 16 / 10;
          object-fit: cover;
          object-position: top center;
          display: block;
        }
        .cap {
          flex: 1;
          padding: 28px 28px;
          display: flex;
          flex-direction: column;
          justify-content: center;
          gap: 8px;
        }
        .cap strong {
          display: block;
          font-family: "Space Grotesk", sans-serif;
          font-size: 28px;
          line-height: 1.15;
          letter-spacing: -0.02em;
        }
        .cap span { font-size: 19px; color: var(--muted); }
        .cap .pill-mini {
          display: inline-block;
          align-self: flex-start;
          margin-top: 8px;
          padding: 6px 14px;
          border-radius: 999px;
          background: rgba(179,50,26,0.1);
          color: var(--signal);
          font-family: "Space Grotesk", sans-serif;
          font-size: 15px;
          font-weight: 700;
          letter-spacing: 0.06em;
          text-transform: uppercase;
        }
        .note {
          font-family: "Space Grotesk", sans-serif;
          font-size: 22px;
          color: var(--signal);
          font-weight: 600;
          letter-spacing: 0.02em;
        }
      </style></head><body><div class="canvas">
        <div class="top-bar">
          <img class="wordmark" src="${assets.wordmarkDark}" alt="WEBORA" />
          <span class="meta-tag">CLIENT WORK</span>
        </div>
        <div class="body-area" style="gap:24px">
          <div class="eyebrow">03 — LIVE BUILDS</div>
          <h1>Built for real businesses. Live right now.</h1>
          <div class="shots">
            <div class="frame">
              <div class="frame-media">
                <div class="chrome">
                  <span class="dot r"></span><span class="dot"></span><span class="dot"></span>
                  <span class="url-bar">glossbossautomotive.online</span>
                </div>
                <img class="shot-img" src="${assets.glossboss}" alt="Gloss Boss Automotive live build" />
              </div>
              <div class="cap">
                <strong>Gloss Boss Automotive</strong>
                <span>glossbossautomotive.online</span>
                <span class="pill-mini">Live · Automotive</span>
              </div>
            </div>
            <div class="frame">
              <div class="frame-media">
                <div class="chrome">
                  <span class="dot r"></span><span class="dot"></span><span class="dot"></span>
                  <span class="url-bar">harvesterparts.in</span>
                </div>
                <img class="shot-img" src="${assets.harvesterparts}" alt="Harvester Parts live build" />
              </div>
              <div class="cap">
                <strong>Harvester Parts</strong>
                <span>harvesterparts.in</span>
                <span class="pill-mini">Live · B2B Catalogue</span>
              </div>
            </div>
          </div>
          <div class="note">Actual site captures. Zero placeholder mockups.</div>
        </div>
        <div class="footer-bar">
          <span>webora.design</span>
          <span>04 / 06 · Swipe &rarr;</span>
        </div>
      </div></body></html>`,
    },
    {
      name: "slide-05.png",
      html: `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>
        ${baseStyle(1080, 1350, assets, false)}
        h1 { font-size: 70px; }
        .timeline {
          position: relative;
          display: flex;
          flex-direction: column;
          gap: 34px;
          padding-left: 56px;
          margin-top: 12px;
        }
        .timeline::before {
          content: "";
          position: absolute;
          left: 16px;
          top: 18px;
          bottom: 18px;
          width: 4px;
          background: var(--signal);
        }
        .step {
          position: relative;
          background: var(--plinth);
          border: 1.5px solid var(--rule);
          border-radius: 10px;
          padding: 32px 36px;
        }
        .step::before {
          content: "";
          position: absolute;
          left: -50px;
          top: 40px;
          width: 24px;
          height: 24px;
          border-radius: 50%;
          background: var(--signal);
          border: 4px solid var(--paper);
        }
        .s-tag {
          font-family: "Space Grotesk", sans-serif;
          font-size: 20px;
          font-weight: 700;
          letter-spacing: 0.1em;
          color: var(--signal);
          text-transform: uppercase;
        }
        .s-title {
          font-family: "Space Grotesk", sans-serif;
          font-size: 40px;
          font-weight: 600;
          letter-spacing: -0.03em;
          margin: 8px 0 8px;
        }
        .s-desc {
          font-size: 25px;
          line-height: 1.4;
          color: var(--muted);
        }
      </style></head><body><div class="canvas">
        <div class="top-bar">
          <img class="wordmark" src="${assets.wordmarkDark}" alt="WEBORA" />
          <span class="meta-tag">PROCESS</span>
        </div>
        <div class="body-area">
          <div class="eyebrow">04 — DESIGN × CODE × AI</div>
          <h1>From brief to live website — fast.</h1>
          <div class="timeline">
            <div class="step">
              <div class="s-tag">01 · 10-min brief</div>
              <div class="s-title">Lock the goal &amp; offer</div>
              <div class="s-desc">Share your current link, services, and WhatsApp or booking path.</div>
            </div>
            <div class="step">
              <div class="s-tag">02 · Under 60 mins</div>
              <div class="s-title">Review a live preview</div>
              <div class="s-desc">Click through a real custom-built page on your phone — zero PDF guesswork.</div>
            </div>
            <div class="step">
              <div class="s-tag">03 · Same-day launch</div>
              <div class="s-title">Refine &amp; go live</div>
              <div class="s-desc">Standard business &amp; landing pages polished, QA-checked, and deployed fast.</div>
            </div>
          </div>
        </div>
        <div class="footer-bar">
          <span>webora.design</span>
          <span>05 / 06 · Swipe &rarr;</span>
        </div>
      </div></body></html>`,
    },
    {
      name: "slide-06.png",
      html: `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>
        ${baseStyle(1080, 1350, assets, true)}
        h1 { font-size: 78px; color: var(--paper); }
        .accent-bar { background: var(--highlight); }
        .cta-box { margin-top: 12px; }
        .dm-hint {
          font-family: "Space Grotesk", sans-serif;
          font-size: 24px;
          color: var(--highlight);
          font-weight: 600;
          letter-spacing: 0.04em;
          margin-top: 14px;
        }
      </style></head><body><div class="canvas">
        <div class="top-bar">
          <img class="wordmark" src="${assets.wordmarkLight}" alt="WEBORA" />
          <span class="meta-tag">START NOW</span>
        </div>
        <div class="body-area">
          <div class="accent-bar"></div>
          <div class="eyebrow">READY TO SEE YOURS?</div>
          <h1>Want to see your website rebuilt?</h1>
          <p class="subline">DM <strong style="color:#f8f5ef">&ldquo;PREVIEW&rdquo;</strong> with your current link or Instagram handle for honest mobile feedback and a live preview before you commit.</p>
          <div class="cta-box">
            <div class="pill">webora.design/start-project &nbsp;&middot;&nbsp; WhatsApp: +91 98148 00017</div>
            <div class="dm-hint">@webora.web.design &middot; Standard sites launched same day</div>
          </div>
        </div>
        <div class="footer-bar">
          <span>WEBORA STUDIO</span>
          <span>06 / 06 · Save &amp; Share</span>
        </div>
      </div></body></html>`,
    },
  ];
}

function buildReelScenes(assets) {
  return [
    {
      name: "scene-01.png",
      html: `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>
        ${baseStyle(1080, 1920, assets, false)}
        h1 { font-size: 92px; }
        .subline { font-size: 38px; }
      </style></head><body><div class="canvas">
        <div class="top-bar">
          <img class="wordmark" src="${assets.wordmarkDark}" alt="WEBORA" />
          <span class="meta-tag">60-MIN PREVIEW</span>
        </div>
        <div class="body-area">
          <div class="accent-bar"></div>
          <div class="eyebrow" style="font-size:26px">STOP WAITING 6 WEEKS</div>
          <h1>Most agencies pitch PDFs.<br/><span style="color:var(--signal)">We show a live preview in 60 minutes.</span></h1>
          <p class="subline">Built for local businesses &amp; founders ready to convert mobile visitors.</p>
        </div>
        <div class="footer-bar">
          <span>webora.design</span>
          <span>01 / 06</span>
        </div>
      </div></body></html>`,
    },
    {
      name: "scene-02.png",
      html: `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>
        ${baseStyle(1080, 1920, assets, true)}
        h1 { font-size: 86px; color: var(--paper); }
        .bullet {
          padding: 32px 0;
          border-top: 1.5px solid var(--rule-dark);
          font-size: 40px;
          font-weight: 500;
          color: rgba(239,235,227,0.92);
        }
        .bullet:last-child { border-bottom: 1.5px solid var(--rule-dark); }
      </style></head><body><div class="canvas">
        <div class="top-bar">
          <img class="wordmark" src="${assets.wordmarkLight}" alt="WEBORA" />
          <span class="meta-tag">THE OLD WAY</span>
        </div>
        <div class="body-area">
          <div class="eyebrow" style="font-size:26px">WHY WEBSITES FAIL</div>
          <h1>Paying upfront just to guess.</h1>
          <div>
            <div class="bullet">Weeks of calls before seeing one screen</div>
            <div class="bullet">Slow pages with buried WhatsApp buttons</div>
            <div class="bullet">Visitors bounce in 3 seconds on mobile</div>
          </div>
        </div>
        <div class="footer-bar">
          <span>@webora.web.design</span>
          <span>02 / 06</span>
        </div>
      </div></body></html>`,
    },
    {
      name: "scene-03.png",
      html: `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>
        ${baseStyle(1080, 1920, assets, false)}
        h1 { font-size: 78px; }
        .shot-wrap {
          border-radius: 14px;
          overflow: hidden;
          border: 2px solid var(--rule);
          background: var(--plinth);
        }
        .shot-wrap img { width: 100%; height: auto; aspect-ratio: 16 / 10; object-fit: cover; object-position: top center; display: block; }
        .shot-cap { padding: 24px 28px; font-family: "Space Grotesk", sans-serif; font-size: 32px; font-weight: 600; }
      </style></head><body><div class="canvas">
        <div class="top-bar">
          <img class="wordmark" src="${assets.wordmarkDark}" alt="WEBORA" />
          <span class="meta-tag">LIVE BUILD 01</span>
        </div>
        <div class="body-area">
          <div class="eyebrow" style="font-size:24px">REAL CLIENT LAUNCH</div>
          <h1>Gloss Boss Automotive</h1>
          <div class="shot-wrap">
            <img src="${assets.glossboss}" alt="Gloss Boss Automotive" />
            <div class="shot-cap">glossbossautomotive.online <span style="color:var(--signal);font-size:24px;margin-left:12px">LIVE</span></div>
          </div>
        </div>
        <div class="footer-bar">
          <span>Actual site capture</span>
          <span>03 / 06</span>
        </div>
      </div></body></html>`,
    },
    {
      name: "scene-04.png",
      html: `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>
        ${baseStyle(1080, 1920, assets, false)}
        h1 { font-size: 78px; }
        .shot-wrap {
          border-radius: 14px;
          overflow: hidden;
          border: 2px solid var(--rule);
          background: var(--plinth);
        }
        .shot-wrap img { width: 100%; height: auto; aspect-ratio: 16 / 10; object-fit: cover; object-position: top center; display: block; }
        .shot-cap { padding: 24px 28px; font-family: "Space Grotesk", sans-serif; font-size: 32px; font-weight: 600; }
      </style></head><body><div class="canvas">
        <div class="top-bar">
          <img class="wordmark" src="${assets.wordmarkDark}" alt="WEBORA" />
          <span class="meta-tag">LIVE BUILD 02</span>
        </div>
        <div class="body-area">
          <div class="eyebrow" style="font-size:24px">B2B CATALOGUE LIVE</div>
          <h1>Harvester Parts</h1>
          <div class="shot-wrap">
            <img src="${assets.harvesterparts}" alt="Harvester Parts" />
            <div class="shot-cap">harvesterparts.in <span style="color:var(--signal);font-size:24px;margin-left:12px">LIVE</span></div>
          </div>
        </div>
        <div class="footer-bar">
          <span>Zero placeholder mockups</span>
          <span>04 / 06</span>
        </div>
      </div></body></html>`,
    },
    {
      name: "scene-05.png",
      html: `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>
        ${baseStyle(1080, 1920, assets, false)}
        h1 { font-size: 80px; }
        .cards { display: flex; flex-direction: column; gap: 28px; }
        .step {
          background: var(--plinth);
          border: 1.5px solid var(--rule);
          border-left: 8px solid var(--signal);
          border-radius: 10px;
          padding: 34px 36px;
        }
        .step small { font-family: "Space Grotesk", sans-serif; font-size: 24px; color: var(--signal); font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; }
        .step strong { display: block; font-family: "Space Grotesk", sans-serif; font-size: 44px; margin-top: 8px; }
      </style></head><body><div class="canvas">
        <div class="top-bar">
          <img class="wordmark" src="${assets.wordmarkDark}" alt="WEBORA" />
          <span class="meta-tag">HOW IT WORKS</span>
        </div>
        <div class="body-area">
          <div class="eyebrow" style="font-size:24px">DESIGN × CODE × AI</div>
          <h1>Brief to live site — same day.</h1>
          <div class="cards">
            <div class="step"><small>01 · 10-Min Brief</small><strong>Goals, offer &amp; WhatsApp CTA</strong></div>
            <div class="step"><small>02 · Under 60 Mins</small><strong>Review a real live preview</strong></div>
            <div class="step"><small>03 · Same-Day Launch</small><strong>Mobile QA &amp; live domain</strong></div>
          </div>
        </div>
        <div class="footer-bar">
          <span>webora.design</span>
          <span>05 / 06</span>
        </div>
      </div></body></html>`,
    },
    {
      name: "scene-06.png",
      html: `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>
        ${baseStyle(1080, 1920, assets, true)}
        h1 { font-size: 92px; color: var(--paper); }
        .subline { font-size: 38px; }
        .pill { font-size: 30px; padding: 28px 42px; text-align: center; }
      </style></head><body><div class="canvas">
        <div class="top-bar">
          <img class="wordmark" src="${assets.wordmarkLight}" alt="WEBORA" />
          <span class="meta-tag">DM PREVIEW</span>
        </div>
        <div class="body-area">
          <div class="accent-bar" style="background:var(--highlight)"></div>
          <div class="eyebrow" style="font-size:26px">READY TO SEE YOURS?</div>
          <h1>DM &ldquo;PREVIEW&rdquo; with your website link.</h1>
          <p class="subline">Get honest mobile feedback and a live preview before you commit.</p>
          <div class="pill">webora.design/start-project<br/>+91 98148 00017</div>
        </div>
        <div class="footer-bar">
          <span>@webora.web.design</span>
          <span>06 / 06</span>
        </div>
      </div></body></html>`,
    },
  ];
}

const CAROUSEL_CAPTION = `Most agencies pitch PDFs for 6 weeks before you see a single real screen.

At Webora, once we lock a 10-minute brief, you see a live custom preview in under 60 minutes — with standard business and landing pages launched the same day.

Swipe through the 4 things every high-converting homepage answers in seconds, plus two real live builds (glossbossautomotive.online & harvesterparts.in).

Want honest mobile feedback on your current site?
DM "PREVIEW" with your link or Instagram handle, or start here: webora.design/start-project
WhatsApp: +91 98148 00017

#webdesign #webdesignindia #smallbusinessindia #businesswebsite #landingpagedesign #webdevelopment #chandigarhbusiness #punjabbusiness #digitalpresence #weborastudio`;

const REEL_CAPTION = `6 weeks of PDF proposals vs. a live website preview in under 60 minutes.

Swipe-stopping design, fast mobile performance, and a clear WhatsApp/booking path — built from real strategy, not cookie-cutter templates.

Comment or DM "PREVIEW" with your current website link for honest mobile feedback before you commit.
webora.design/start-project · WhatsApp: +91 98148 00017

#webdesign #reelsindia #smallbusinessindia #websitepreview #webdevelopment #businessgrowth #localbusinessindia #chandigarh #patiala #weborastudio`;

const REEL_VOICEOVER = `Scene 1 (0–4s): Most agencies pitch PDFs for six weeks. At Webora, we show you a live website preview in under sixty minutes.
Scene 2 (4–8s): No more paying upfront just to guess, waiting through weeks of calls, or losing mobile visitors to buried WhatsApp buttons.
Scene 3 (8–12s): Real build one: Gloss Boss Automotive — live right now and built to turn clicks into bookings.
Scene 4 (12–16s): Real build two: Harvester Parts — a fast B2B catalogue replacing heavy PDFs.
Scene 5 (16–20s): Ten-minute brief, live preview in under sixty minutes, and same-day launch for standard sites.
Scene 6 (20–24s): Want to see yours rebuilt? DM "PREVIEW" with your link or message us on WhatsApp at +91 98148 00017.`;

function getArg(flag, fallback) {
  const index = process.argv.indexOf(flag);
  return index !== -1 && process.argv[index + 1]
    ? process.argv[index + 1]
    : fallback;
}

function stitchReelWithFfmpeg(ffmpegBin, musicPath = "") {
  const inputs = [];
  for (let i = 1; i <= 6; i++) {
    const framePath = path.join(
      REEL_DIR,
      `scene-${String(i).padStart(2, "0")}.png`,
    );
    inputs.push("-loop", "1", "-t", "4.5", "-i", framePath);
  }

  const filterParts = [];
  for (let i = 0; i < 6; i++) {
    filterParts.push(
      `[${i}:v]scale=1080:1920,zoompan=z='min(zoom+0.0005,1.06)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=135:s=1080x1920:fps=30,format=yuv420p,setsar=1[v${i}]`,
    );
  }
  filterParts.push(
    "[v0][v1]xfade=transition=fade:duration=0.5:offset=4[x1]",
    "[x1][v2]xfade=transition=slideleft:duration=0.5:offset=8[x2]",
    "[x2][v3]xfade=transition=fade:duration=0.5:offset=12[x3]",
    "[x3][v4]xfade=transition=slideleft:duration=0.5:offset=16[x4]",
    "[x4][v5]xfade=transition=fade:duration=0.5:offset=20[outv]",
  );

  const hasMusic = Boolean(musicPath && existsSync(musicPath));
  const encoders = ["libx264", "h264_mf", "h264_nvenc", "mpeg4"];
  let lastStderr = "";
  for (const encoder of encoders) {
    const args = [
      "-y",
      ...inputs,
      ...(hasMusic ? ["-stream_loop", "-1", "-i", musicPath] : []),
      "-filter_complex",
      filterParts.join(";"),
      "-map",
      "[outv]",
      ...(hasMusic ? ["-map", "6:a", "-af", "volume=0.22", "-c:a", "aac", "-b:a", "128k", "-shortest"] : []),
      "-c:v",
      encoder,
      "-pix_fmt",
      "yuv420p",
      ...(encoder === "mpeg4" ? ["-q:v", "4"] : []),
      "-r",
      "30",
      "-t",
      "24.5",
      "-movflags",
      "+faststart",
      REEL_MP4_PATH,
    ];
    try {
      execFileSync(ffmpegBin, args, { stdio: ["ignore", "pipe", "pipe"] });
      return { ok: true, encoder, stderr: "" };
    } catch (error) {
      lastStderr =
        error && typeof error === "object" && "stderr" in error
          ? String(error.stderr)
          : error instanceof Error
            ? error.message
            : String(error);
    }
  }
  return { ok: false, encoder: "", stderr: lastStderr };
}

async function main() {
  await mkdir(CAROUSEL_DIR, { recursive: true });
  await mkdir(REEL_DIR, { recursive: true });

  const assets = {
    fontSpaceGrotesk: await toDataUri(
      path.join(PUBLIC_DIR, "fonts", "space-grotesk-latin.woff2"),
      "font/woff2",
    ),
    fontDmSans: await toDataUri(
      path.join(PUBLIC_DIR, "fonts", "dm-sans-latin.woff2"),
      "font/woff2",
    ),
    wordmarkDark: await toDataUri(
      path.join(PUBLIC_DIR, "brand", "webora-wordmark-dark.svg"),
      "image/svg+xml",
    ),
    wordmarkLight: await toDataUri(
      path.join(PUBLIC_DIR, "brand", "webora-wordmark-light.svg"),
      "image/svg+xml",
    ),
    glossboss: await toDataUri(
      path.join(PUBLIC_DIR, "projects", "screen-glossboss.webp"),
      "image/webp",
    ),
    harvesterparts: await toDataUri(
      path.join(PUBLIC_DIR, "projects", "screen-harvesterparts.webp"),
      "image/webp",
    ),
  };

  const slides = buildCarouselSlides(assets);
  const scenes = buildReelScenes(assets);

  const browser = await chromium.launch();
  try {
    const carouselPage = await browser.newPage({
      viewport: { width: 1080, height: 1350 },
      deviceScaleFactor: 1,
    });
    for (const slide of slides) {
      await carouselPage.setContent(slide.html, { waitUntil: "load" });
      await carouselPage.evaluate(() => document.fonts.ready);
      const outPath = path.join(CAROUSEL_DIR, slide.name);
      await carouselPage.screenshot({ path: outPath, fullPage: false });
      const info = await stat(outPath);
      console.log(`Carousel rendered: ${outPath} (1080x1350, ${info.size} bytes)`);
    }
    await carouselPage.close();

    const reelPage = await browser.newPage({
      viewport: { width: 1080, height: 1920 },
      deviceScaleFactor: 1,
    });
    for (const scene of scenes) {
      await reelPage.setContent(scene.html, { waitUntil: "load" });
      await reelPage.evaluate(() => document.fonts.ready);
      const outPath = path.join(REEL_DIR, scene.name);
      await reelPage.screenshot({ path: outPath, fullPage: false });
      const info = await stat(outPath);
      console.log(`Reel frame rendered: ${outPath} (1080x1920, ${info.size} bytes)`);
    }
    await reelPage.close();
  } finally {
    await browser.close();
  }

  await writeFile(path.join(CAROUSEL_DIR, "caption.txt"), `${CAROUSEL_CAPTION}\n`, "utf8");
  await writeFile(path.join(REEL_DIR, "caption.txt"), `${REEL_CAPTION}\n`, "utf8");
  await writeFile(
    path.join(REEL_DIR, "voiceover-script.txt"),
    `${REEL_VOICEOVER}\n`,
    "utf8",
  );

  const ffmpegBin = resolveFfmpegPath();
  if (!ffmpegBin) {
    console.log(
      "FFMPEG_STATUS: NOT_FOUND on PATH or known Windows directories (set FFMPEG_PATH to stitch reel-01-60min-preview.mp4). All 6 vertical 1080x1920 PNG frames + caption.txt + voiceover-script.txt are saved.",
    );
    return;
  }

  const musicArg = getArg("--music", "");
  const musicPath = musicArg ? path.resolve(musicArg) : "";
  if (musicPath && !existsSync(musicPath)) {
    console.warn(`MUSIC_WARNING: File not found (${musicPath}); proceeding without background audio.`);
  }
  console.log(`FFMPEG_BIN: ${ffmpegBin}${musicPath && existsSync(musicPath) ? ` · MUSIC: ${musicPath}` : ""}`);
  const stitched = stitchReelWithFfmpeg(ffmpegBin, musicPath);
  if (stitched.ok) {
    const mp4Info = await stat(REEL_MP4_PATH);
    console.log(
      `FFMPEG_STATUS: OK (encoder=${stitched.encoder}) — MP4 rendered: ${REEL_MP4_PATH} (1080x1920, ${mp4Info.size} bytes)`,
    );

    const introOpts = resolveIntroOptions(process.argv.slice(2));
    if (introOpts.enabled) {
      const merged = concatIntroWithReel(ffmpegBin, {
        introPath: introOpts.introPath,
        bodyPath: REEL_MP4_PATH,
        outputPath: REEL_WITH_INTRO_MP4_PATH,
        position: introOpts.position,
      });
      if (merged.ok) {
        const introInfo = await stat(REEL_WITH_INTRO_MP4_PATH);
        console.log(
          `INTRO_STATUS: OK (position=${introOpts.position}, encoder=${merged.encoder}) — ${REEL_WITH_INTRO_MP4_PATH} (1080x1920, aac 48kHz, ${introInfo.size} bytes)`,
        );
      } else {
        console.error(`INTRO_STATUS: FAILED — ${merged.stderr}`);
      }
    } else {
      console.log(`INTRO_STATUS: SKIPPED (${introOpts.missingReason})`);
    }
  } else {
    console.error(`FFMPEG_STATUS: FAILED — ${stitched.stderr}`);
    console.log(
      "Kept all 6 vertical 1080x1920 PNG scene frames + caption.txt + voiceover-script.txt.",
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
