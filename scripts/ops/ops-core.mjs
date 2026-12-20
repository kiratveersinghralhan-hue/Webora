import { readFileSync, existsSync } from "node:fs";
import { randomUUID } from "node:crypto";

const PROTECTED_STAGES = new Set([
  "CONTACTED",
  "INTERESTED",
  "MEETING_BOOKED",
  "PROPOSAL_SENT",
  "WON",
  "LOST",
]);

/**
 * Parse RFC-4180 CSV text into an array of row objects keyed by header names.
 */
export function parseCsv(text) {
  const cleaned = String(text ?? "").replace(/^\uFEFF/, "");
  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (inQuotes) {
      if (ch === '"') {
        if (cleaned[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && cleaned[i + 1] === "\n") i++;
      row.push(field);
      field = "";
      if (row.length > 1 || row[0] !== "") rows.push(row);
      row = [];
    } else {
      field += ch;
    }
  }
  if (field !== "" || row.length > 0) {
    row.push(field);
    if (row.length > 1 || row[0] !== "") rows.push(row);
  }
  if (rows.length === 0) return [];
  const headers = rows[0].map((h) => h.trim());
  return rows.slice(1).map((values) =>
    Object.fromEntries(
      headers.map((header, index) => [header, (values[index] ?? "").trim()]),
    ),
  );
}

/**
 * Serialize an array of objects to RFC-4180 CSV using explicit column order.
 */
export function stringifyCsv(rows, columns) {
  const escapeCell = (value) => {
    const str = value === null || value === undefined ? "" : String(value);
    return /[",\r\n]/.test(str) ? `"${str.replaceAll('"', '""')}"` : str;
  };
  const lines = [columns.map(escapeCell).join(",")];
  for (const item of rows) {
    lines.push(columns.map((col) => escapeCell(item[col])).join(","));
  }
  return `${lines.join("\n")}\n`;
}

/**
 * Load key-value pairs from a local .env.local file without logging any values.
 */
export function loadLocalEnv(envPath) {
  const parsed = {};
  if (envPath && existsSync(envPath)) {
    const raw = readFileSync(envPath, "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const match = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(
        trimmed,
      );
      if (!match) continue;
      const key = match[1];
      const val = match[2].trim().replace(/^(['"])(.*)\1$/, "$2");
      parsed[key] = val;
    }
  }
  return { ...parsed, ...process.env };
}

/**
 * Normalize a URL or domain string to a canonical lowercase domain without
 * protocol, www., port, query, fragment, or path for reliable deduplication.
 */
export function normalizeDomain(rawUrl) {
  const input = String(rawUrl ?? "").trim();
  if (!input || /\s/.test(input)) return "";
  if (/^[a-z][a-z0-9+.-]*:/i.test(input) && !/^https?:\/\//i.test(input)) {
    return "";
  }
  const withScheme = /^https?:\/\//i.test(input) ? input : `https://${input}`;
  try {
    const parsed = new URL(withScheme);
    if (!/^https?:$/i.test(parsed.protocol) || parsed.username || parsed.password) {
      return "";
    }
    const host = parsed.hostname.toLowerCase().replace(/^www\./, "").trim();
    if (!host || !host.includes(".")) return "";
    return host;
  } catch {
    return "";
  }
}

const FREE_SUBDOMAIN_HOSTS = [
  "grexa.site",
  "blogspot.com",
  "wixsite.com",
  "wordpress.com",
  "weebly.com",
  "sites.google.com",
  "business.site",
  "carrd.co",
];

const PLACEHOLDER_TERMS = [
  "lorem ipsum",
  "lily taylor",
  "olivia smith",
  "ava brown",
  "amelia jones",
  "john doe",
  "example.com",
];

/**
 * Detect whether a URL or domain sits on a free/temporary hosting subdomain.
 */
export function detectFreeSubdomain(rawUrl) {
  const domain = normalizeDomain(rawUrl);
  if (!domain) return { isFreeSubdomain: false, freeSubdomainProvider: "" };
  for (const host of FREE_SUBDOMAIN_HOSTS) {
    if (domain === host || domain.endsWith(`.${host}`)) {
      return { isFreeSubdomain: true, freeSubdomainProvider: host };
    }
  }
  return { isFreeSubdomain: false, freeSubdomainProvider: "" };
}

/**
 * Merge CTA/conversion signals discovered on a secondary /contact, /book, or
 * /track page into homepage signals so multi-page/JS sites avoid false flags.
 */
export function mergeContactPageSignals(homeSignals, contactSignals) {
  if (!contactSignals || !contactSignals.reachable) return homeSignals;
  const hasWhatsappCta = Boolean(
    homeSignals.hasWhatsappCta || contactSignals.hasWhatsappCta,
  );
  const hasPhoneOrEmailCta = Boolean(
    homeSignals.hasPhoneOrEmailCta || contactSignals.hasPhoneOrEmailCta,
  );
  const hasFormElement = Boolean(
    homeSignals.hasFormElement || contactSignals.hasFormElement,
  );
  const hasBookingOrEnquiryCta = Boolean(
    homeSignals.hasBookingOrEnquiryCta || contactSignals.hasBookingOrEnquiryCta,
  );
  return {
    ...homeSignals,
    hasWhatsappCta,
    hasPhoneOrEmailCta,
    hasFormElement,
    hasBookingOrEnquiryCta,
    hasAnyConversionCta:
      hasWhatsappCta || hasBookingOrEnquiryCta || hasPhoneOrEmailCta,
    contactPageChecked: true,
    contactPageUrl: contactSignals.finalUrl || "",
  };
}

/**
 * Extract technical, SEO, mobile, placeholder, subdomain, and conversion signals
 * from raw or Playwright-rendered HTML and HTTP metadata.
 */
export function analyzeHtmlSignals(html, responseMeta = {}) {
  const source = String(html ?? "");
  const visibleSource = source
    .replace(/<script\b[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[\s\S]*?<\/style>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ");
  const status = Number(responseMeta.status ?? (source ? 200 : 0));
  const fetchError = responseMeta.fetchError
    ? String(responseMeta.fetchError)
    : "";
  const reachable = !fetchError && status >= 200 && status < 400;
  const finalUrl = String(responseMeta.finalUrl ?? "");
  const isHttps = finalUrl
    ? /^https:\/\//i.test(finalUrl)
    : Boolean(responseMeta.isHttps);

  const { isFreeSubdomain, freeSubdomainProvider } =
    detectFreeSubdomain(finalUrl);

  const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(source);
  const title = titleMatch
    ? titleMatch[1].replace(/\s+/g, " ").trim()
    : "";
  const hasTitle =
    title.length >= 6 &&
    !/^(untitled|home|welcome|index|just a moment|coming soon)$/i.test(title);

  const descMatch =
    /<meta\b[^>]*name=["']description["'][^>]*content=["']([^"']*)["'][^>]*>/i.exec(
      source,
    ) ||
    /<meta\b[^>]*content=["']([^"']*)["'][^>]*name=["']description["'][^>]*>/i.exec(
      source,
    );
  const metaDescription = descMatch ? descMatch[1].trim() : "";
  const hasMetaDescription = metaDescription.length >= 30;

  const hasViewport = /<meta\b[^>]*name=["']viewport["'][^>]*>/i.test(source);
  const hasWhatsappCta =
    /(?:wa\.me\/|api\.whatsapp\.com|whatsapp\.com\/send|\bwhatsapp\b)/i.test(
      source,
    );
  const hasPhoneOrEmailCta = /(?:href=["'](?:tel:|mailto:))/i.test(source);
  const hasFormElement = /<form\b/i.test(source);
  const hasBookingOrEnquiryCta =
    hasFormElement ||
    /(?:book\s+(?:now|online|an?\s+appointment|consultation)|get\s+a\s+quote|request\s+(?:a\s+)?quote|start\s+a\s+project|enquire\s+now|schedule\s+a\s+call|calendly\.com|add\s+to\s+cart|track\s+your|\bappointment\b|\bcontact\s+us\b|type=["']submit["']|role=["']button["'][^>]*>(?:[^<]*(?:book|contact|enquir|call|whatsapp|track)))/i.test(
      source,
    );
  const hasAnyConversionCta =
    hasWhatsappCta || hasBookingOrEnquiryCta || hasPhoneOrEmailCta;

  const placeholderMatches = [];
  if (reachable && visibleSource) {
    const plainText = visibleSource.replace(/<[^>]+>/g, " ");
    for (const term of PLACEHOLDER_TERMS) {
      const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const re = new RegExp(`\\b${escaped}\\b`, "i");
      const found = re.exec(plainText);
      if (found) placeholderMatches.push(found[0]);
    }
  }
  const hasPlaceholderContent = placeholderMatches.length > 0;

  const byteLength =
    typeof responseMeta.byteLength === "number"
      ? responseMeta.byteLength
      : Buffer.byteLength(source, "utf8");
  const latencyMs = Number(responseMeta.latencyMs ?? 0);
  const isBloated = byteLength > 600_000;
  const isSlow = latencyMs > 2500;

  return {
    reachable,
    status,
    fetchError,
    finalUrl,
    isHttps,
    isFreeSubdomain,
    freeSubdomainProvider,
    title,
    hasTitle,
    metaDescription,
    hasMetaDescription,
    hasViewport,
    hasWhatsappCta,
    hasPhoneOrEmailCta,
    hasFormElement,
    hasBookingOrEnquiryCta,
    hasAnyConversionCta,
    hasPlaceholderContent,
    placeholderMatches,
    byteLength,
    latencyMs,
    isBloated,
    isSlow,
  };
}

function chooseRecommendedService(industry, problems, hasWebsite) {
  const ind = String(industry ?? "").toLowerCase();
  if (/e-?commerce|retail|fashion|manufactur|wholesale|catalogue|parts/.test(ind)) {
    return "E-commerce";
  }
  if (!hasWebsite) {
    return "Business websites";
  }
  if (problems.length >= 2) {
    return "Website redesign";
  }
  if (/clinic|dental|health|beauty|automotive|salon|restaurant|caf/.test(ind)) {
    return "Business websites";
  }
  return "Landing pages";
}

/**
 * Score a prospect from 0 to 100 based on verifiable website gaps, recommend
 * the best-fit Webora service, and draft a concise diagnostic outreach note.
 */
export function scoreLead(signals, prospect = {}) {
  const businessName = String(prospect.business_name ?? "your business").trim();
  const isExample = /EXAMPLE_DO_NOT_SEND/i.test(
    `${businessName} ${prospect.website_url ?? ""} ${prospect.public_contact ?? ""}`,
  );
  const cleanName = businessName
    .replace(/^EXAMPLE_DO_NOT_SEND\s*[—:-]?\s*/i, "")
    .trim() || "there";
  const hasContactSignal = Boolean(
    String(prospect.public_contact ?? "").trim() ||
      String(prospect.social_profile ?? "").trim(),
  );
  const domain = normalizeDomain(prospect.website_url);
  const hasWebsiteUrl = Boolean(domain);
  const subdomainCheck = detectFreeSubdomain(prospect.website_url);
  const isFreeSubdomain = Boolean(
    signals.isFreeSubdomain || subdomainCheck.isFreeSubdomain,
  );
  const placeholderMatches = Array.isArray(signals.placeholderMatches)
    ? signals.placeholderMatches
    : [];

  const problems = [];
  let score = 20 + (hasContactSignal ? 8 : 0);

  if (!hasWebsiteUrl) {
    score = 68 + (hasContactSignal ? 10 : 0);
    problems.push(
      "No dedicated business website linked (relying solely on directory or social profile)",
    );
  } else if (!signals.reachable) {
    score = 72 + (hasContactSignal ? 8 : 0);
    problems.push(
      `Public website (${domain}) is unreachable or returning an error`,
    );
  } else {
    if (placeholderMatches.length > 0) {
      score += 30;
      const quoted = placeholderMatches.map((m) => `"${m}"`).join(", ");
      problems.push(
        `PLACEHOLDER_CONTENT: Leaked template placeholder text detected on live page (${quoted})`,
      );
    }
    if (isFreeSubdomain) {
      score += 25;
      problems.push(
        `FREE_SUBDOMAIN: Hosted on a free temporary subdomain (${domain}) instead of a dedicated custom domain`,
      );
    }
    if (!signals.isHttps) {
      score += 18;
      problems.push("Website loads over insecure HTTP (browser 'Not Secure' warning)");
    }
    if (!signals.hasViewport) {
      score += 24;
      problems.push("Missing mobile viewport tag (desktop layout shrinks on smartphones)");
    }
    if (
      !signals.hasBookingOrEnquiryCta &&
      !signals.hasWhatsappCta &&
      !signals.hasPhoneOrEmailCta
    ) {
      score += 22;
      problems.push("No verified direct enquiry form, booking button, or WhatsApp CTA on homepage");
    } else if (!signals.hasBookingOrEnquiryCta && !signals.hasWhatsappCta) {
      score += 10;
      problems.push("No direct WhatsApp or online booking button alongside phone/email links");
    }
    if (!signals.hasTitle || !signals.hasMetaDescription) {
      score += 12;
      problems.push(
        !signals.hasMetaDescription && signals.hasTitle
          ? "Missing meta description for Google search snippets"
          : "Incomplete Google search metadata (title or meta description missing)",
      );
    }
    if (signals.isSlow || signals.isBloated) {
      score += 12;
      problems.push(
        signals.isBloated
          ? `Heavy initial HTML payload (${Math.round(signals.byteLength / 1024)} KB)`
          : `Slow initial server response (${Math.round(signals.latencyMs)} ms)`,
      );
    }
  }

  const lead_score = Math.max(0, Math.min(100, Math.round(score)));
  const identified_problem =
    problems.length > 0
      ? problems.join("; ")
      : "Core technical, mobile, and conversion checks look healthy";
  const recommended_service = isFreeSubdomain
    ? "Landing pages"
    : chooseRecommendedService(
        prospect.industry,
        problems,
        hasWebsiteUrl && signals.reachable,
      );

  const isCorporateOutletPage =
    /\/locate-our-outlets\//i.test(String(prospect.website_url ?? "")) ||
    domain === "thedetailingmafia.com";
  const speedSec =
    Number(signals.latencyMs ?? 0) >= 4000
      ? (Number(signals.latencyMs) / 1000).toFixed(1)
      : "";
  const payloadKb =
    Number(signals.byteLength ?? 0) >= 500_000
      ? Math.round(Number(signals.byteLength) / 1024)
      : 0;

  let draftBody;
  if (isCorporateOutletPage) {
    draftBody = `Hi ${cleanName} team — I saw your Patiala outlet is currently linked through a corporate franchise directory page instead of a dedicated local booking page. At Webora (https://webora.design), we build focused local landing pages that turn city searches directly into WhatsApp enquiries. After a quick 10-minute brief, I can show your first live preview in under 60 minutes — want to see a concept?`;
  } else if (problems.length > 0) {
    const observations = [];
    if (placeholderMatches.length > 0) {
      observations.push(
        `template placeholder text (${placeholderMatches.map((m) => `"${m}"`).join(", ")}) is visible on the live page`,
      );
    }
    if (isFreeSubdomain) {
      observations.push(
        `your site sits on a free temporary subdomain (${domain}) instead of your own custom domain`,
      );
    }
    if (signals.reachable && (!signals.hasTitle || !signals.hasMetaDescription)) {
      observations.push("your Google meta description is missing");
    }
    if (signals.reachable && speedSec) {
      observations.push(`initial load took ${speedSec}s`);
    }
    if (signals.reachable && payloadKb) {
      observations.push(`initial HTML is ${payloadKb} KB`);
    }
    if (observations.length === 0) {
      observations.push(
        problems[0].charAt(0).toLowerCase() + problems[0].slice(1),
      );
    }
    const summaryText = observations.slice(0, 2).join(" and ");
    draftBody = `Hi ${cleanName} team — I checked your website while reviewing ${prospect.industry || "local"} businesses${prospect.location ? ` in ${prospect.location}` : ""} and noticed ${summaryText}. At Webora (https://webora.design), we build fast, mobile-first ${recommended_service.toLowerCase()} engineered for direct WhatsApp and booking enquiries. After a 10-minute brief, we show a live preview in under 60 minutes — happy to share a quick concept if useful.`;
  } else {
    draftBody = `Hi ${cleanName} team — reviewed your website and liked how cleanly it runs. If you ever plan a seasonal landing page or sharper booking flow, Webora (https://webora.design) delivers a custom live preview in under 60 minutes after a quick brief.`;
  }

  const outreach_draft = isExample
    ? `[EXAMPLE_DO_NOT_SEND] ${draftBody}`
    : draftBody;

  return {
    lead_score,
    identified_problem,
    recommended_service,
    outreach_draft,
  };
}

function leadDedupeKey(lead) {
  const domain = normalizeDomain(lead.website_url);
  if (domain) return `domain:${domain}`;
  const name = String(lead.business_name ?? "").trim().toLowerCase();
  const loc = String(lead.location ?? "").trim().toLowerCase();
  return `name:${name}|${loc}`;
}

/**
 * Merge incoming audited leads into existing CRM records by normalized domain,
 * preserving existing pipeline_stage and human_approved flags.
 */
export function deduplicateLeads(existingLeads = [], incomingLeads = []) {
  const map = new Map();
  const nowIso = new Date().toISOString();

  for (const existing of existingLeads) {
    const key = leadDedupeKey(existing);
    map.set(key, {
      ...existing,
      human_approved: Boolean(existing.human_approved),
    });
  }

  for (const incoming of incomingLeads) {
    const key = leadDedupeKey(incoming);
    const prev = map.get(key);
    const defaultStage =
      Number(incoming.lead_score ?? 0) >= 50 ? "QUALIFIED" : "DISCOVERED";

    if (!prev) {
      map.set(key, {
        id: incoming.id || randomUUID(),
        created_at: incoming.created_at || nowIso,
        updated_at: incoming.updated_at || nowIso,
        business_name: incoming.business_name || "",
        website_url: incoming.website_url || "",
        normalized_domain: normalizeDomain(incoming.website_url),
        industry: incoming.industry || "",
        location: incoming.location || "",
        public_contact: incoming.public_contact || "",
        social_profile: incoming.social_profile || "",
        identified_problem: incoming.identified_problem || "",
        recommended_service: incoming.recommended_service || "Business websites",
        lead_score: Number(incoming.lead_score ?? 0),
        pipeline_stage: incoming.pipeline_stage || defaultStage,
        next_followup_at: incoming.next_followup_at || null,
        source: incoming.source || "WEBSITE_AUDIT",
        audit_mode: incoming.audit_mode || "",
        outreach_draft: incoming.outreach_draft || "",
        human_approved: false,
        notes: incoming.notes || "",
      });
    } else {
      const keepStage =
        PROTECTED_STAGES.has(prev.pipeline_stage) ||
        prev.pipeline_stage === "QUALIFIED"
          ? prev.pipeline_stage
          : defaultStage;
      map.set(key, {
        ...prev,
        updated_at: incoming.updated_at || nowIso,
        website_url: incoming.website_url || prev.website_url,
        normalized_domain:
          normalizeDomain(incoming.website_url) ||
          normalizeDomain(prev.website_url),
        industry: incoming.industry || prev.industry,
        location: incoming.location || prev.location,
        public_contact: incoming.public_contact || prev.public_contact,
        social_profile: incoming.social_profile || prev.social_profile,
        audit_mode: incoming.audit_mode || prev.audit_mode || "",
        identified_problem:
          incoming.identified_problem || prev.identified_problem,
        recommended_service:
          incoming.recommended_service || prev.recommended_service,
        lead_score: Number(incoming.lead_score ?? prev.lead_score ?? 0),
        pipeline_stage: keepStage,
        // Never overwrite an already human-approved outreach draft or approval flag
        outreach_draft: prev.human_approved
          ? prev.outreach_draft
          : incoming.outreach_draft || prev.outreach_draft,
        human_approved: Boolean(prev.human_approved),
        notes: prev.human_approved
          ? prev.notes || incoming.notes || ""
          : incoming.notes || prev.notes || "",
      });
    }
  }

  return [...map.values()].sort(
    (a, b) => Number(b.lead_score ?? 0) - Number(a.lead_score ?? 0),
  );
}

/**
 * Build the daily executive Markdown briefing across content calendar, leads,
 * follow-ups, inbound enquiries, and operational safety gates.
 */
export function buildDailyBrief({
  dateStr,
  calendarRows = [],
  leads = [],
  enquiries = [],
  syncStatus = "LOCAL_CRM_ONLY",
}) {
  const isApprovedRow = (row) =>
    String(row.Approved_By_Human ?? "").toUpperCase() === "TRUE";

  const todaysPosts = calendarRows.filter((row) => row.Date === dateStr);
  const upcomingPosts = calendarRows
    .filter((row) => row.Date > dateStr)
    .slice(0, 3);
  const pendingPostApprovals = todaysPosts.filter(
    (row) => !isApprovedRow(row) && row.Status !== "PUBLISHED",
  );

  const qualifiedUnapprovedLeads = leads.filter(
    (lead) =>
      !lead.human_approved &&
      (lead.pipeline_stage === "QUALIFIED" || Number(lead.lead_score) >= 50),
  );
  const approvedReadyToContact = leads.filter(
    (lead) => lead.human_approved && lead.pipeline_stage === "QUALIFIED",
  );
  const dueFollowUps = leads.filter(
    (lead) =>
      lead.next_followup_at &&
      String(lead.next_followup_at).slice(0, 10) <= dateStr &&
      !["WON", "LOST"].includes(lead.pipeline_stage),
  );

  const stageCounts = leads.reduce((acc, lead) => {
    const st = lead.pipeline_stage || "DISCOVERED";
    acc[st] = (acc[st] || 0) + 1;
    return acc;
  }, {});

  const lines = [
    `# WEBORA — DAILY OPERATIONS BRIEFING (${dateStr})`,
    "",
    `> **Safety Gate:** Zero outbound messages or social posts execute without \`human_approved = true\`.`,
    "",
    "## 1. Action Required (Human Approval Queue)",
    "",
  ];

  if (
    pendingPostApprovals.length === 0 &&
    qualifiedUnapprovedLeads.length === 0
  ) {
    lines.push("- No pending content or outreach approvals queued right now.");
  } else {
    if (pendingPostApprovals.length > 0) {
      lines.push(
        `### Content Awaiting Approval Today (${pendingPostApprovals.length})`,
      );
      for (const post of pendingPostApprovals) {
        lines.push(
          `- **Day ${post.Day} (${post.Channel} · ${post.Format}):** *${post.Title}* — Status: \`${post.Status}\` | \`Approved_By_Human = ${post.Approved_By_Human}\``,
        );
      }
      lines.push("");
    }
    if (qualifiedUnapprovedLeads.length > 0) {
      lines.push(
        `### Qualified Leads Awaiting Outreach Review (${qualifiedUnapprovedLeads.length})`,
      );
      for (const lead of qualifiedUnapprovedLeads.slice(0, 10)) {
        lines.push(
          `- **${lead.business_name}** (\`${lead.website_url || "no-site"}\` · Score **${lead.lead_score}/100** · *${lead.recommended_service}*)`,
          `  - **Gap:** ${lead.identified_problem}`,
          `  - **Draft:** ${lead.outreach_draft}`,
        );
      }
      lines.push("");
    }
  }

  lines.push("## 2. Today's Content & Reel Execution", "");
  if (todaysPosts.length === 0) {
    lines.push(`- No calendar entry scheduled exactly on \`${dateStr}\`.`);
  } else {
    for (const post of todaysPosts) {
      lines.push(
        `- **Day ${post.Day} — ${post.Channel} (${post.Format}):** **${post.Title}**`,
        `  - **Hook:** "${post.Hook}"`,
        `  - **Asset:** \`${post.Asset_Path}\``,
        `  - **Status:** \`${post.Status}\` | **Human Approved:** \`${post.Approved_By_Human}\``,
        ...(post.Notes ? [`  - **Notes:** ${post.Notes}`] : []),
      );
    }
  }
  if (upcomingPosts.length > 0) {
    lines.push("", "### Next 3 Queued Calendar Slots");
    for (const next of upcomingPosts) {
      lines.push(
        `- \`${next.Date}\` (Day ${next.Day} · ${next.Channel} · ${next.Format}): *${next.Title}* [status: \`${next.Status}\`]`,
      );
    }
  }

  lines.push("", "## 3. Lead Pipeline & Follow-Ups", "");
  const stageSummary =
    Object.keys(stageCounts).length > 0
      ? Object.entries(stageCounts)
          .map(([stage, count]) => `${stage}: **${count}**`)
          .join(" · ")
      : "No leads recorded in CRM yet";
  lines.push(
    `- **Total CRM Leads:** **${leads.length}** (${stageSummary})`,
    `- **Approved & Ready for Manual/Queued Send:** **${approvedReadyToContact.length}**`,
    `- **Follow-Ups Due on or Before ${dateStr}:** **${dueFollowUps.length}**`,
    `- **Inbound Website Enquiries Captured:** **${enquiries.length}**`,
  );

  if (dueFollowUps.length > 0) {
    lines.push("", "### Due Follow-Ups");
    for (const item of dueFollowUps) {
      lines.push(
        `- **${item.business_name}** (${item.pipeline_stage}) — Due: \`${String(item.next_followup_at).slice(0, 10)}\` | Contact: \`${item.public_contact || item.social_profile || "N/A"}\``,
      );
    }
  }

  lines.push(
    "",
    "## 4. System Health",
    "",
    `- **Briefing Date:** \`${dateStr}\``,
    `- **30-Day Content Calendar Loaded:** **${calendarRows.length}** rows`,
    `- **Storage & Sync Mode:** \`${syncStatus}\``,
    `- **Approval Enforcement:** Active (\`human_approved = false\` default across leads and content queue)`,
    "",
  );

  return lines.join("\n");
}

/**
 * Escape text safely for HTML embedding.
 */
export function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/**
 * Convert a business or topic label into a clean filesystem-safe kebab slug.
 */
export function slugify(value) {
  return (
    String(value ?? "")
      .toLowerCase()
      .replace(/^example_do_not_send\s*[—:-]?\s*/i, "sample-")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "client"
  );
}

/**
 * Evaluate a public Reddit post for website/conversion/storefront help intent,
 * filter out locked/removed/self-promotional threads, and generate a helpful,
 * zero-link, non-promotional community reply draft (human_approved = false).
 */
export function scoreRedditPost(post = {}) {
  const title = String(post.title ?? "").trim();
  const body = String(post.selftext ?? "").trim();
  const combined = `${title}\n${body}`;

  if (
    post.locked ||
    post.over_18 ||
    post.removed_by_category ||
    !title ||
    /^\[(removed|deleted)\]$/i.test(body)
  ) {
    return {
      skip: true,
      skip_reason: "locked_removed_or_empty",
      relevance_score: 0,
      pain_category: "NONE",
      reply_draft: "",
      human_approved: false,
    };
  }

  const promoPattern =
    /(?:\[for\s*hire\]|\bfor\s+hire\b|\bwe\s+build\s+websites\b|\bmy\s+web\s+design\s+agency\b|\bdm\s+me\s+for\b|\boffering\s+free\s+websites\b|\bhire\s+me\b|\bi\s+will\s+build\s+your\s+website\b)/i;
  if (promoPattern.test(combined)) {
    return {
      skip: true,
      skip_reason: "self_promotion_or_vendor_pitch",
      relevance_score: 0,
      pain_category: "NONE",
      reply_draft: "",
      human_approved: false,
    };
  }

  let score = 0;
  if (
    /(?:roast\s+my\s+(?:website|landing\s+page|store)|(?:website|landing\s+page|store|catalogue)[\s\S]{0,60}\b(?:feedback|critique|review|not\s+converting)\b|(?:traffic|clicks|visitors)[\s\S]{0,60}\b(?:no|zero)\s+(?:sales|leads|enquiries|conversions|orders)\b|need\s+a\s+(?:new\s+)?website|redesign(?:ing)?\s+(?:my|our)\s+(?:site|website)|website\s+isn'?t\s+getting\s+leads)/i.test(
      combined,
    )
  ) {
    score += 46;
  }
  if (
    /\b(?:website|landing\s+page|homepage|storefront|e-?commerce\s+site|online\s+store|web\s+design|redesign|product\s+catalogue)\b/i.test(
      combined,
    )
  ) {
    score += 24;
  }
  if (
    /\b(?:conversion|bounce\s+rate|mobile|slow|page\s+speed|seo|enquir(?:y|ies)|bookings?|checkout|above\s+the\s+fold|cta|trust|wix|squarespace|shopify|wordpress)\b/i.test(
      combined,
    )
  ) {
    score += 18;
  }
  if (/(?:\?|\bhelp\b|\badvice\b|\bfeedback\b|\bthoughts\b|\bstruggling\b)/i.test(combined)) {
    score += 12;
  }

  const relevance_score = Math.max(0, Math.min(100, score));
  if (relevance_score < 35) {
    return {
      skip: true,
      skip_reason: "low_website_intent",
      relevance_score,
      pain_category: "NONE",
      reply_draft: "",
      human_approved: false,
    };
  }

  let pain_category;
  let reply_draft;

  if (/\b(?:traffic|bounce|converting|conversion|no\s+sales|no\s+leads|checkout|cart)\b/i.test(combined)) {
    pain_category = "CONVERSION_DROP";
    reply_draft =
      "When a page gets clicks without enquiries or sales, three checks above the fold usually expose the leak fastest:\n\n1. State the exact offer and who it is for in the first headline (visitors on mobile give you ~3 seconds before bouncing).\n2. Replace generic 'Contact Us' menus with one unmistakable primary action (a short enquiry step, booking slot, or direct WhatsApp/call trigger) visible without scrolling.\n3. Put concrete proof right beside that action—real work photos, clear deliverables, or transparent pricing tiers—so a first-time visitor does not have to guess if you are active and credible.";
  } else if (/\b(?:slow|speed|mobile|viewport|bloat|lighthouse|cls)\b/i.test(combined)) {
    pain_category = "MOBILE_SPEED";
    reply_draft =
      "Mobile speed and layout shifts usually hurt small-business sites more than desktop visuals. A quick triage order that works reliably:\n\n1. Test on a real 390px phone viewport first—make sure the headline, primary button, and proof fit cleanly without pinch-zooming or horizontal scroll.\n2. Convert hero and product images to properly sized WebP with explicit width/height attributes so the layout never jumps while loading.\n3. Trim third-party chat widgets and heavy animation scripts on initial load; static HTML + self-hosted WOFF2 fonts make a site feel instant even on mid-range mobile data.";
  } else if (/\b(?:redesign|outdated|refresh|rebuild|migrating)\b/i.test(combined)) {
    pain_category = "REDESIGN_ADVICE";
    reply_draft =
      "Before changing visuals on a redesign, audit what is already earning search traffic or referrals so you do not lose existing equity:\n\n1. Keep every working URL path (or map 1:1 canonicals/redirects) so existing bookmarks and Google rankings carry over.\n2. Rewrite the homepage around your customer's decision order: clear offer -> real proof/examples -> how the process works -> friction-free enquiry.\n3. Simplify navigation to 4–5 high-intent destinations rather than burying core services inside dropdowns.";
  } else {
    pain_category = "LAUNCH_STRUCTURE";
    reply_draft =
      "For a first business website, clarity beats page count every time. A clean 5-part structure on a single fast page often outperforms a sprawling 10-page template:\n\n1. Opening headline: exactly what you do, who you serve, and one primary CTA button.\n2. Visual proof: 2–3 real examples, photos, or transparent scope cards.\n3. How it works: 3–4 plain-language steps from first enquiry to delivery.\n4. Answers to common buyer hesitations (timeline, scope, or starting price).\n5. Direct, low-friction contact path tested end-to-end on mobile.";
  }

  return {
    skip: false,
    skip_reason: "",
    relevance_score,
    pain_category,
    reply_draft,
    human_approved: false,
  };
}

/**
 * Strict pre-flight gate before any social/video post can be published via API.
 */
export function evaluatePublishReadiness(
  calendarRow,
  { assetExists = false, hasMetaCreds = false, hasYoutubeCreds = false } = {},
) {
  if (!calendarRow || typeof calendarRow !== "object") {
    return { ready: false, reason: "Blocked: Missing calendar row record" };
  }
  if (calendarRow.Approved_By_Human !== "TRUE") {
    return {
      ready: false,
      reason: "Blocked: Approved_By_Human must be explicitly set to TRUE",
    };
  }
  const status = String(calendarRow.Status ?? "").toUpperCase();
  if (!["APPROVED", "SCHEDULED"].includes(status)) {
    return {
      ready: false,
      reason: `Blocked: Status is "${calendarRow.Status || "EMPTY"}" (must be APPROVED or SCHEDULED)`,
    };
  }
  if (!assetExists) {
    return {
      ready: false,
      reason: `Blocked: Local media asset missing on disk (${calendarRow.Asset_Path || "no path"})`,
    };
  }

  const channel = String(calendarRow.Channel ?? "").toUpperCase();
  if (channel === "INSTAGRAM" || channel === "FACEBOOK") {
    if (!hasMetaCreds) {
      return {
        ready: false,
        reason:
          "Blocked: Meta Graph API credentials (IG_USER_ID / META_GRAPH_ACCESS_TOKEN) not configured in .env.local",
      };
    }
    return {
      ready: true,
      reason: "Ready: Human-approved, asset verified, and Meta Graph API configured",
    };
  }

  if (channel === "YOUTUBE_SHORTS") {
    if (!hasYoutubeCreds) {
      return {
        ready: false,
        reason:
          "Blocked: YouTube Data API v3 credentials (YOUTUBE_ACCESS_TOKEN) not configured in .env.local",
      };
    }
    return {
      ready: true,
      reason: "Ready: Human-approved, asset verified, and YouTube Data API v3 configured",
    };
  }

  return {
    ready: false,
    reason: `Blocked: Platform "${channel || "UNKNOWN"}" requires manual founder posting (automated API publishing disabled)`,
  };
}

const TIER_CATALOG = {
  launchpad: {
    label: "Launchpad / Essential Web Presence",
    defaultPrice: "₹14,999 – ₹24,999",
    defaultTimeline: "First live preview in < 60 minutes (after kickoff); same-day completion",
    deliverables: [
      "Custom V3 editorial direction & responsive mobile-first design",
      "Focused conversion architecture (up to 3 core pages or high-converting landing flow)",
      "Direct WhatsApp + structured enquiry brief integration",
      "Technical SEO foundations (prerendered HTML, Open Graph, sitemap, schema.org JSON-LD)",
      "Custom domain, SSL & production deployment handoff",
    ],
  },
  growth: {
    label: "Business Growth Website",
    defaultPrice: "₹35,000 – ₹65,000",
    defaultTimeline: "First live preview in < 60 minutes (after kickoff); 1–3 day full multi-page polish",
    deliverables: [
      "Complete multi-page brand & service architecture (up to 8 custom routes)",
      "Conversion-engineered enquiry / booking journey with attribution capture",
      "Case-study or service-catalogue presentation tailored to your buyers",
      "Self-hosted variable typography, performance optimization & zero-tracker privacy setup",
      "Full cross-device QA (320px mobile through 1920px desktop) + launch support",
    ],
  },
  ecommerce: {
    label: "E-Commerce / Custom Interactive Experience",
    defaultPrice: "₹75,000+",
    defaultTimeline: "Interactive direction preview in < 60 minutes; milestone delivery scoped to catalogue",
    deliverables: [
      "Bespoke storefront, B2B product catalogue, or interactive 3D/motion web experience",
      "Structured category discovery, product detail templates & enquiry/checkout pathway",
      "60fps procedural motion / WebGL engineering with graceful mobile & reduced-motion fallbacks",
      "Comprehensive SEO, structured data & production hosting architecture",
      "Dedicated post-launch refinement & handover documentation",
    ],
  },
  memory_gifts: {
    label: "Memory Gifts — Personal Keepsake Website",
    defaultPrice: "₹999 – ₹4,999 (Little Moments ₹999 · Our Story ₹2,499 · Forever Edition ₹4,999)",
    defaultTimeline: "Preview in < 60 minutes; finished keepsake website within 90 minutes of work starting",
    deliverables: [
      "Handcrafted private memory website composed from your photographs & personal letter",
      "Story chapters, milestone timeline & optional background song (Our Story / Forever Edition)",
      "Optional family wishes wall & printable QR keepsake card (Forever Edition)",
      "Private WhatsApp-ready link (with optional password protection)",
    ],
  },
};

function resolveTierConfig(serviceTier) {
  const raw = String(serviceTier ?? "").toLowerCase();
  if (/memory|gift|keepsake/.test(raw)) return TIER_CATALOG.memory_gifts;
  if (/e-?commerce|store|catalogue|custom|interactive|75/.test(raw)) {
    return TIER_CATALOG.ecommerce;
  }
  if (/launch|landing|essential|starter|14,999/.test(raw)) {
    return TIER_CATALOG.launchpad;
  }
  return TIER_CATALOG.growth;
}

/**
 * Generate paired V3.3-branded Markdown and printable HTML commercial proposals,
 * stamped DRAFT — REQUIRES FOUNDER APPROVAL BEFORE SENDING.
 */
export function buildProposalDocuments({
  clientName = "Client Team",
  businessName = "Prospective Business",
  websiteUrl = "",
  serviceTier = "Business Growth",
  identifiedProblem = "Opportunity to establish a clearer, mobile-first digital presence and direct enquiry journey.",
  timeline = "",
  priceRange = "",
  dateStr = new Date().toISOString().slice(0, 10),
} = {}) {
  const tier = resolveTierConfig(serviceTier);
  const resolvedPriceRange = priceRange || tier.defaultPrice;
  const resolvedTimeline = timeline || tier.defaultTimeline;
  const slug = slugify(businessName);
  const approvalBanner = "DRAFT — REQUIRES FOUNDER APPROVAL BEFORE SENDING";

  const markdown = [
    `> **${approvalBanner}**`,
    "",
    `# WEBORA — PROJECT PROPOSAL: ${businessName}`,
    "",
    `- **Prepared For:** ${clientName} (${businessName})`,
    ...(websiteUrl ? [`- **Current URL Reviewed:** ${websiteUrl}`] : []),
    `- **Date:** ${dateStr}`,
    `- **Recommended Engagement:** ${tier.label}`,
    `- **Estimated Investment:** **${resolvedPriceRange}**`,
    `- **Target Turnaround:** ${resolvedTimeline}`,
    "",
    "---",
    "",
    "## 1. Diagnostic Context & Opportunity",
    "",
    identifiedProblem,
    "",
    "Your website is part of your sales process—it is where first impressions become trust, where curiosity becomes clarity, and where a visitor becomes your next customer.",
    "",
    "## 2. Recommended Scope & Deliverables",
    "",
    ...tier.deliverables.map((item) => `- ${item}`),
    "",
    "## 3. The Webora Same-Day / 60-Minute Preview Workflow",
    "",
    "1. **Discover & Brief Alignment:** Confirm goals, offer hierarchy, and visual references.",
    "2. **Live Preview in Under 60 Minutes:** Once we start work, you review a working custom preview within 60 minutes—never a generic static wireframe weeks later.",
    "3. **Refine & Responsive QA:** Polish copy, mobile touch targets, SEO metadata, and enquiry routing together.",
    "4. **Launch & Handover:** Final verification, domain connection, and live deployment.",
    "",
    "## 4. Commercial Investment & Milestone Terms",
    "",
    `- **Engagement Tier:** ${tier.label}`,
    `- **Investment Range:** **${resolvedPriceRange}** *(final fixed figure confirmed prior to kickoff)*`,
    "- **Payment Structure:**",
    "  - **50% Kickoff Milestone** upon scope confirmation to commence build",
    "  - **50% Completion Milestone** upon final review approval prior to public DNS/launch handover",
    "",
    "---",
    "",
    "**WEBORA — Independent Web Design Studio**  ",
    "Web: https://webora.design · Email: kiratveersinghralhan@gmail.com · Phone / WhatsApp: +91 98148 00017",
    "",
  ].join("\n");

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Proposal — ${escapeHtml(businessName)} | WEBORA</title>
  <style>
    :root {
      --paper: #efebe3;
      --plinth: #f8f5ef;
      --ink: #14130f;
      --muted: #5c584f;
      --signal: #b3321a;
      --rule: rgba(20, 19, 15, 0.16);
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      background: var(--paper);
      color: var(--ink);
      font-family: "DM Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      line-height: 1.6;
      padding: 40px 20px;
    }
    .sheet {
      max-width: 860px;
      margin: 0 auto;
      background: var(--plinth);
      border: 1px solid var(--rule);
      border-radius: 6px;
      padding: 48px 52px;
    }
    .approval-banner {
      background: var(--signal);
      color: #f8f5ef;
      font-family: "Courier New", monospace;
      font-size: 12px;
      font-weight: 700;
      letter-spacing: 0.1em;
      padding: 10px 14px;
      border-radius: 3px;
      margin-bottom: 32px;
      text-transform: uppercase;
    }
    header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 24px;
      border-bottom: 1px solid var(--rule);
      padding-bottom: 24px;
      margin-bottom: 32px;
    }
    .wordmark {
      font-family: "Space Grotesk", Arial, sans-serif;
      font-size: 26px;
      font-weight: 600;
      letter-spacing: -0.04em;
    }
    .wordmark span { color: var(--signal); margin-left: 2px; }
    .eyebrow {
      font-family: "Courier New", monospace;
      font-size: 12px;
      letter-spacing: 0.12em;
      color: var(--muted);
      text-transform: uppercase;
    }
    h1 {
      font-family: "Space Grotesk", Arial, sans-serif;
      font-size: 34px;
      line-height: 1.1;
      letter-spacing: -0.04em;
      margin: 8px 0 16px;
    }
    h2 {
      font-family: "Space Grotesk", Arial, sans-serif;
      font-size: 20px;
      letter-spacing: -0.02em;
      margin: 32px 0 12px;
      padding-top: 20px;
      border-top: 1px solid var(--rule);
    }
    .meta-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 14px 24px;
      background: var(--paper);
      padding: 20px 24px;
      border-radius: 4px;
      border-left: 3px solid var(--signal);
    }
    .meta-grid small {
      display: block;
      font-family: "Courier New", monospace;
      font-size: 11px;
      letter-spacing: 0.08em;
      color: var(--muted);
      text-transform: uppercase;
    }
    .meta-grid strong { font-size: 15px; }
    ul, ol { padding-left: 20px; }
    li { margin-bottom: 8px; }
    footer {
      margin-top: 40px;
      padding-top: 20px;
      border-top: 1px solid var(--rule);
      display: flex;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 12px;
      font-size: 13px;
      color: var(--muted);
    }
    @media print {
      body { background: #fff; padding: 0; }
      .sheet { border: 0; padding: 24px; max-width: none; }
      .approval-banner { border: 1px solid var(--signal); }
    }
  </style>
</head>
<body>
  <article class="sheet">
    <div class="approval-banner">${escapeHtml(approvalBanner)}</div>
    <header>
      <div>
        <div class="wordmark">webora<span>&#10035;</span></div>
        <div class="eyebrow">Independent Web Design &amp; Development Studio</div>
      </div>
      <div class="eyebrow">Issued ${escapeHtml(dateStr)}</div>
    </header>

    <div class="eyebrow">Project Proposal</div>
    <h1>${escapeHtml(businessName)}</h1>

    <section class="meta-grid" aria-label="Proposal summary">
      <div><small>Prepared For</small><strong>${escapeHtml(clientName)}</strong></div>
      <div><small>Recommended Scope</small><strong>${escapeHtml(tier.label)}</strong></div>
      <div><small>Estimated Investment</small><strong>${escapeHtml(resolvedPriceRange)}</strong></div>
      <div><small>Turnaround</small><strong>${escapeHtml(resolvedTimeline)}</strong></div>
      ${websiteUrl ? `<div style="grid-column: 1 / -1"><small>Reviewed Presence</small><strong>${escapeHtml(websiteUrl)}</strong></div>` : ""}
    </section>

    <h2>01 / Diagnostic Context &amp; Opportunity</h2>
    <p>${escapeHtml(identifiedProblem)}</p>
    <p>Your website is part of your sales process&mdash;where first impressions become trust, curiosity becomes clarity, and a visitor becomes your next customer.</p>

    <h2>02 / Recommended Deliverables</h2>
    <ul>
      ${tier.deliverables.map((item) => `<li>${escapeHtml(item)}</li>`).join("\n      ")}
    </ul>

    <h2>03 / Same-Day &amp; 60-Minute Preview Workflow</h2>
    <ol>
      <li><strong>Discover &amp; Brief Alignment:</strong> Confirm business goals, audience, and offer structure.</li>
      <li><strong>First Preview in Under 60 Minutes:</strong> Once work starts, review a live custom preview within 60 minutes.</li>
      <li><strong>Refine &amp; Device QA:</strong> Polish copy, responsive mobile layouts, and direct enquiry/WhatsApp paths.</li>
      <li><strong>Launch &amp; Handover:</strong> Domain configuration, SEO verification, and live deployment.</li>
    </ol>

    <h2>04 / Investment &amp; Milestone Terms</h2>
    <ul>
      <li><strong>Estimated Investment:</strong> ${escapeHtml(resolvedPriceRange)} <em>(final fixed quote confirmed prior to kickoff)</em></li>
      <li><strong>50% Kickoff Milestone:</strong> Due upon scope approval to begin design &amp; engineering.</li>
      <li><strong>50% Launch Milestone:</strong> Due upon final preview sign-off prior to live production handover.</li>
    </ul>

    <footer>
      <span>WEBORA &middot; https://webora.design</span>
      <span>kiratveersinghralhan@gmail.com &middot; +91 98148 00017</span>
    </footer>
  </article>
</body>
</html>
`;

  return {
    slug,
    tierLabel: tier.label,
    resolvedPriceRange,
    resolvedTimeline,
    markdown,
    html,
  };
}

/**
 * Extract a clean Indian phone/WhatsApp digit string (91XXXXXXXXXX) when present.
 */
export function extractIndianPhoneDigits(contactStr) {
  const raw = String(contactStr ?? "");
  const parts = raw.split(/[|,;/]/);
  for (const part of parts) {
    if (part.includes("@")) continue;
    const digits = part.replace(/\D/g, "");
    if (digits.length === 10 && /^[6-9]/.test(digits)) {
      return `91${digits}`;
    }
    if (digits.length === 11 && digits.startsWith("0") && /^0[6-9]/.test(digits)) {
      return `91${digits.slice(1)}`;
    }
    if (digits.length === 12 && digits.startsWith("91") && /^91[6-9]/.test(digits)) {
      return digits;
    }
  }
  return "";
}

/**
 * Extract the first valid email address from a public_contact string.
 */
export function extractEmailAddress(contactStr) {
  const match = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.exec(
    String(contactStr ?? ""),
  );
  return match ? match[0].trim() : "";
}

/**
 * Extract international E.164 digits from an explicit +<country> phone string
 * when not matched as an Indian mobile number (e.g., +44 7876 556656 -> 447876556656).
 */
function extractInternationalPhoneDigits(contactStr) {
  const parts = String(contactStr ?? "").split(/[|,;/]/);
  for (const part of parts) {
    if (part.includes("@")) continue;
    const trimmed = part.trim();
    if (!trimmed.startsWith("+")) continue;
    const digits = trimmed.replace(/\D/g, "");
    if (digits.length >= 10 && digits.length <= 15) {
      return digits;
    }
  }
  return "";
}

/**
 * Build pre-filled 1-click WhatsApp, mailto, and local mark-sent helper links for a lead.
 */
export function buildOutreachLinks(lead = {}) {
  const contact = String(lead.public_contact ?? "");
  const draft = String(lead.outreach_draft ?? "");
  const business = String(lead.business_name ?? "Website Enquiry").trim();
  const domain = normalizeDomain(lead.website_url) || String(lead.normalized_domain ?? "").trim();

  const phoneDigits =
    extractIndianPhoneDigits(contact) ||
    extractInternationalPhoneDigits(contact);
  const email = extractEmailAddress(contact);

  const whatsappUrl = phoneDigits
    ? `https://wa.me/${phoneDigits}?text=${encodeURIComponent(draft)}`
    : "";
  const subject = `Quick mobile website note for ${business}`;
  const mailtoUrl = email
    ? `mailto:${email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(draft)}`
    : "";

  const safeDomain = domain || business.replace(/['"`]/g, "");
  const markSentCmd = `$p="D:\\Development\\Webora\\marketing\\crm\\leads-crm.json"; $d=Get-Content $p -Raw | ConvertFrom-Json; $d | Where-Object { $_.normalized_domain -eq '${safeDomain}' -or $_.business_name -eq '${business.replace(/'/g, "''")}' } | ForEach-Object { $_.pipeline_stage='CONTACTED'; $_.human_approved=$true; $_.updated_at=(Get-Date).ToUniversalTime().ToString('o') }; $d | ConvertTo-Json -Depth 6 | Set-Content $p -Encoding UTF8`;

  return { whatsappUrl, mailtoUrl, markSentCmd };
}

/**
 * Render a self-contained, zero-secret local HTML Visual Operations Console
 * styled in WEBORA's V3.3 Evergreen Signature palette (#efebe3 / #14130f / #b3321a)
 * with 1-click wa.me / mailto: send links, clipboard copy controls, and media previews.
 */
export function buildOpsDashboardHtml({
  dateStr,
  calendarRows = [],
  leads = [],
  redditQueue = [],
  proposals = [],
  mediaStatus = {},
  previewMap = {},
  syncStatus = "LOCAL_CRM_ONLY",
} = {}) {
  const isCalendarApproved = (r) =>
    String(r.Approved_By_Human ?? "").toUpperCase() === "TRUE";
  const sortedLeads = [...leads].sort(
    (a, b) => Number(b.lead_score ?? 0) - Number(a.lead_score ?? 0),
  );
  const countByStage = (stage) =>
    leads.filter((l) => String(l.pipeline_stage ?? "").toUpperCase() === stage)
      .length;
  const publishedPosts = calendarRows.filter((r) => r.Status === "PUBLISHED");
  const todaysPosts = calendarRows.filter((r) => r.Date === dateStr);
  const pendingContentApprovals = todaysPosts.filter(
    (r) => !isCalendarApproved(r) && r.Status !== "PUBLISHED",
  );
  const unapprovedLeads = sortedLeads.filter(
    (l) => !l.human_approved && Number(l.lead_score ?? 0) >= 50,
  );
  const unapprovedReddit = redditQueue.filter((r) => !r.human_approved);
  const totalPendingApprovals =
    pendingContentApprovals.length +
    unapprovedLeads.length +
    unapprovedReddit.length;

  const carouselSlides = Array.isArray(mediaStatus.carouselSlides)
    ? mediaStatus.carouselSlides
    : [];
  const reelFrames = Array.isArray(mediaStatus.reelFrames)
    ? mediaStatus.reelFrames
    : [];
  const reelMp4Available = Boolean(mediaStatus.reelMp4Available);
  const carouselCaption = String(mediaStatus.carouselCaption ?? "");
  const reelCaption = String(mediaStatus.reelCaption ?? "");
  const mediaReadyLabel =
    carouselSlides.length >= 6
      ? reelMp4Available
        ? "6 PNG + MP4"
        : `6 PNG + ${reelFrames.length} Frames`
      : "Pending";

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>WEBORA — Visual Operations Console (${escapeHtml(dateStr)})</title>
  <style>
    :root {
      --paper: #efebe3;
      --paper-deep: #e4ded2;
      --plinth: #f8f5ef;
      --ink: #14130f;
      --muted: #5c584f;
      --signal: #b3321a;
      --amber-bg: #fff3d6;
      --amber-ink: #8a5200;
      --rule: rgba(20, 19, 15, 0.15);
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      background: var(--paper);
      color: var(--ink);
      font-family: "DM Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      line-height: 1.55;
    }
    .topbar {
      background: var(--ink);
      color: var(--paper);
      padding: 18px clamp(20px, 4vw, 56px);
      display: flex;
      justify-content: space-between;
      align-items: center;
      flex-wrap: wrap;
      gap: 12px;
      border-bottom: 3px solid var(--signal);
    }
    .brand { display: flex; align-items: center; gap: 14px; }
    .wordmark {
      font-family: "Space Grotesk", Arial, sans-serif;
      font-size: 24px;
      font-weight: 600;
      letter-spacing: -0.04em;
    }
    .wordmark span { color: var(--signal); }
    .badge {
      font-family: "Courier New", monospace;
      font-size: 11px;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      padding: 4px 9px;
      border-radius: 3px;
      border: 1px solid rgba(239, 235, 227, 0.25);
    }
    .badge-signal {
      background: var(--signal);
      color: #fff;
      border-color: var(--signal);
      font-weight: 700;
    }
    .badge-pill {
      display: inline-block;
      font-family: "Courier New", monospace;
      font-size: 11px;
      padding: 2px 8px;
      border-radius: 3px;
      background: var(--paper-deep);
      color: var(--ink);
      text-transform: uppercase;
      white-space: nowrap;
    }
    .badge-pill.warn { background: #fbe9e5; color: var(--signal); font-weight: 700; }
    .badge-pill.amber { background: var(--amber-bg); color: var(--amber-ink); font-weight: 700; }
    .badge-pill.ok { background: #e4efe6; color: #1a5e2a; font-weight: 700; }
    main {
      max-width: 1480px;
      margin: 0 auto;
      padding: 32px clamp(20px, 4vw, 56px) 64px;
    }
    .kpis {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(175px, 1fr));
      gap: 14px;
      margin-bottom: 28px;
    }
    .kpi {
      background: var(--plinth);
      border: 1px solid var(--rule);
      border-radius: 5px;
      padding: 16px 18px;
    }
    .kpi small {
      display: block;
      font-family: "Courier New", monospace;
      font-size: 11px;
      letter-spacing: 0.08em;
      color: var(--muted);
      text-transform: uppercase;
    }
    .kpi strong {
      display: block;
      font-family: "Space Grotesk", Arial, sans-serif;
      font-size: 28px;
      line-height: 1.2;
      margin-top: 6px;
    }
    .kpi.alert { border-left: 4px solid var(--signal); }
    .kpi.media { border-left: 4px solid #1a5e2a; }
    section.panel {
      background: var(--plinth);
      border: 1px solid var(--rule);
      border-radius: 6px;
      padding: 24px 26px;
      margin-bottom: 24px;
    }
    section.panel h2 {
      font-family: "Space Grotesk", Arial, sans-serif;
      font-size: 20px;
      letter-spacing: -0.02em;
      margin: 0 0 16px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      flex-wrap: wrap;
      gap: 10px;
      border-bottom: 1px solid var(--rule);
      padding-bottom: 12px;
    }
    .btn {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 7px 12px;
      border-radius: 4px;
      font-family: "Space Grotesk", Arial, sans-serif;
      font-size: 12px;
      font-weight: 600;
      text-decoration: none;
      cursor: pointer;
      border: 1px solid var(--rule);
      background: var(--paper);
      color: var(--ink);
      white-space: nowrap;
    }
    .btn:hover { background: var(--paper-deep); }
    .btn-wa { background: #1a5e2a; color: #fff; border-color: #1a5e2a; }
    .btn-wa:hover { background: #144b21; }
    .btn-mail { background: var(--ink); color: var(--paper); border-color: var(--ink); }
    .btn-mail:hover { background: #2c2922; }
    .btn-signal { background: var(--signal); color: #fff; border-color: var(--signal); }
    .btn-signal:hover { background: #932713; }
    .btn.copied { background: #1a5e2a; color: #fff; border-color: #1a5e2a; }
    .action-stack { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px; }
    .cards {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(340px, 1fr));
      gap: 16px;
    }
    .card {
      background: var(--paper);
      border: 1px solid var(--rule);
      border-radius: 4px;
      padding: 16px 18px;
    }
    .card h3 {
      margin: 0 0 6px;
      font-size: 16px;
      font-family: "Space Grotesk", Arial, sans-serif;
    }
    .meta { font-size: 12px; color: var(--muted); margin-bottom: 8px; }
    pre.draft {
      white-space: pre-wrap;
      word-break: break-word;
      background: var(--plinth);
      border: 1px solid var(--rule);
      border-radius: 3px;
      padding: 10px 12px;
      font-family: inherit;
      font-size: 12.5px;
      margin: 8px 0 0;
    }
    .media-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(175px, 1fr));
      gap: 12px;
      margin-bottom: 18px;
    }
    .media-thumb {
      display: block;
      background: var(--paper);
      border: 1px solid var(--rule);
      border-radius: 4px;
      overflow: hidden;
      text-decoration: none;
      color: var(--ink);
    }
    .media-thumb img { width: 100%; height: auto; display: block; }
    .media-thumb span {
      display: block;
      padding: 6px 8px;
      font-family: "Courier New", monospace;
      font-size: 11px;
      color: var(--muted);
    }
    .media-split {
      display: grid;
      grid-template-columns: minmax(0, 1.8fr) minmax(260px, 1fr);
      gap: 20px;
      align-items: start;
    }
    @media (max-width: 900px) {
      .media-split { grid-template-columns: 1fr; }
    }
    video.reel-player {
      width: 100%;
      max-height: 460px;
      border-radius: 6px;
      background: var(--ink);
      border: 1px solid var(--rule);
    }
    .table-wrap { overflow-x: auto; }
    table { width: 100%; border-collapse: collapse; font-size: 13px; }
    th, td {
      text-align: left;
      padding: 11px 12px;
      border-bottom: 1px solid var(--rule);
      vertical-align: top;
    }
    th {
      font-family: "Courier New", monospace;
      font-size: 11px;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: var(--muted);
    }
    tr.today { background: #fbe9e5; }
  </style>
</head>
<body>
  <header class="topbar">
    <div class="brand">
      <svg width="32" height="32" viewBox="0 0 64 64" aria-hidden="true">
        <rect width="64" height="64" rx="8" fill="#efebe3"/>
        <path transform="translate(12 13) scale(.1)" fill="#14130f" d="M0 0L75 320H130L200 150L270 320H325L400 0H335L285 210L223 50H177L115 210L65 0Z"/>
        <rect x="12" y="50" width="16" height="3" fill="#b3321a"/>
      </svg>
      <div><div class="wordmark">webora<span>&#10035;</span></div></div>
      <span class="badge">Visual Operations Console</span>
    </div>
    <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap">
      <span class="badge">Date: ${escapeHtml(dateStr)}</span>
      <span class="badge">Mode: ${escapeHtml(syncStatus)}</span>
      <span class="badge badge-signal">Human Approval Gate: Active</span>
    </div>
  </header>

  <main>
    <div class="kpis">
      <div class="kpi alert">
        <small>Pending Approvals</small>
        <strong>${totalPendingApprovals}</strong>
      </div>
      <div class="kpi">
        <small>Total Leads</small>
        <strong>${leads.length}</strong>
      </div>
      <div class="kpi">
        <small>Qualified</small>
        <strong>${countByStage("QUALIFIED")}</strong>
      </div>
      <div class="kpi">
        <small>Discovered</small>
        <strong>${countByStage("DISCOVERED")}</strong>
      </div>
      <div class="kpi">
        <small>Contacted</small>
        <strong>${countByStage("CONTACTED")}</strong>
      </div>
      <div class="kpi">
        <small>Won</small>
        <strong>${countByStage("WON")}</strong>
      </div>
      <div class="kpi media">
        <small>Media Ready</small>
        <strong style="font-size:20px">${escapeHtml(mediaReadyLabel)}</strong>
      </div>
      <div class="kpi">
        <small>Calendar / Proposals</small>
        <strong style="font-size:22px">${publishedPosts.length}/${calendarRows.length} · ${proposals.length}</strong>
      </div>
    </div>

    <section class="panel" aria-labelledby="outreach-heading">
      <h2 id="outreach-heading">
        <span>01 / 1-Click Outreach Send Queue (Highest Score First)</span>
        <span class="badge-pill ${unapprovedLeads.length ? "amber" : "ok"}">${unapprovedLeads.length} Awaiting Verification</span>
      </h2>
      ${
        sortedLeads.length === 0
          ? "<p>No leads in CRM yet. Run <code>npm run ops:audit</code> to score prospects.</p>"
          : `<div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Business &amp; Score</th>
                <th>Verified Flaws &amp; Fit</th>
                <th>Draft Message &amp; 1-Click Send Actions</th>
              </tr>
            </thead>
            <tbody>
              ${sortedLeads
                .map((lead, idx) => {
                  const links = buildOutreachLinks(lead);
                  const msgId = `lead-msg-${idx}`;
                  const markId = `lead-mark-${idx}`;
                  const previewId = `lead-preview-${idx}`;
                  const leadSlug = slugify(lead.business_name);
                  const previewInfo =
                    previewMap[leadSlug] ||
                    Object.entries(previewMap).find(
                      ([key]) =>
                        leadSlug === key ||
                        leadSlug.startsWith(`${key}-`) ||
                        key.startsWith(`${leadSlug}-`),
                    )?.[1] ||
                    null;
                  const verifyBadge = lead.human_approved
                    ? `<span class="badge-pill ok">Approved</span>`
                    : `<span class="badge-pill amber">VERIFY ON PHONE</span>`;
                  return `<tr>
                    <td style="min-width:220px">
                      <strong>${escapeHtml(lead.business_name)}</strong><br/>
                      <span class="meta">${escapeHtml(lead.website_url || "No URL")}</span><br/>
                      <span class="meta">${escapeHtml(lead.industry || "General")} &middot; ${escapeHtml(lead.location || "")}</span><br/>
                      <div style="margin-top:6px;display:flex;gap:6px;flex-wrap:wrap">
                        <span class="badge-pill ${Number(lead.lead_score ?? 0) >= 50 ? "warn" : ""}">Score ${Number(lead.lead_score ?? 0)}/100</span>
                        <span class="badge-pill">${escapeHtml(lead.pipeline_stage || "DISCOVERED")}</span>
                        ${verifyBadge}
                      </div>
                      ${lead.public_contact ? `<div class="meta" style="margin-top:6px"><strong>Contact:</strong> ${escapeHtml(lead.public_contact)}</div>` : ""}
                    </td>
                    <td style="min-width:240px;max-width:340px">
                      <div><strong>Recommended:</strong> ${escapeHtml(lead.recommended_service || "Business websites")}</div>
                      <div class="meta" style="margin-top:4px">${escapeHtml(lead.identified_problem)}</div>
                    </td>
                    <td style="min-width:340px">
                      <pre class="draft" id="${msgId}">${escapeHtml(lead.outreach_draft)}</pre>
                      <textarea hidden id="${markId}">${escapeHtml(links.markSentCmd)}</textarea>
                      ${previewInfo ? `<textarea hidden id="${previewId}">${escapeHtml(previewInfo.desktopPngPath)}</textarea>` : ""}
                      <div class="action-stack">
                        ${links.whatsappUrl ? `<a class="btn btn-wa" href="${escapeHtml(links.whatsappUrl)}" target="_blank" rel="noopener noreferrer">Open WhatsApp &nearr;</a>` : ""}
                        ${links.mailtoUrl ? `<a class="btn btn-mail" href="${escapeHtml(links.mailtoUrl)}">Open Email &nearr;</a>` : ""}
                        ${previewInfo ? `<a class="btn btn-signal" href="${escapeHtml(previewInfo.htmlRelPath)}" target="_blank" rel="noopener noreferrer">Open Preview &nearr;</a>` : ""}
                        ${previewInfo ? `<button type="button" class="btn" data-copy-target="${previewId}">Copy Preview PNG</button>` : ""}
                        <button type="button" class="btn" data-copy-target="${msgId}">Copy Message</button>
                        <button type="button" class="btn" data-copy-target="${markId}">Mark Sent?</button>
                      </div>
                    </td>
                  </tr>`;
                })
                .join("")}
            </tbody>
          </table>
        </div>`
      }
    </section>

    <section class="panel" aria-labelledby="media-heading">
      <h2 id="media-heading">
        <span>02 / Ready-to-Post Media (Carousel 01 &amp; Reel 01)</span>
        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
          <a class="btn btn-signal" href="https://www.instagram.com/webora.web.design/" target="_blank" rel="noopener noreferrer">Open @webora.web.design &nearr;</a>
        </div>
      </h2>
      <div class="media-split">
        <div>
          <div class="meta"><strong>6-Slide Instagram Carousel (1080&times;1350 PNG)</strong></div>
          ${
            carouselSlides.length > 0
              ? `<div class="media-grid">${carouselSlides
                  .map(
                    (relPath, idx) => `<a class="media-thumb" href="${escapeHtml(relPath)}" target="_blank" rel="noopener noreferrer">
                      <img src="${escapeHtml(relPath)}" alt="Carousel slide ${idx + 1}" loading="lazy" />
                      <span>slide-0${idx + 1}.png</span>
                    </a>`,
                  )
                  .join("")}</div>`
              : `<p class="meta">Run <code>npm run ops:media</code> to render carousel-01-60min-preview PNG slides.</p>`
          }
          ${
            carouselCaption
              ? `<pre class="draft" id="ig-carousel-caption">${escapeHtml(carouselCaption)}</pre>
                 <div class="action-stack"><button type="button" class="btn btn-signal" data-copy-target="ig-carousel-caption">Copy Instagram Caption</button></div>`
              : ""
          }
        </div>
        <div>
          <div class="meta"><strong>Reel 01 (1080&times;1920 Vertical)</strong></div>
          ${
            reelMp4Available
              ? `<video class="reel-player" controls preload="metadata" src="../reels/reel-01-60min-preview.mp4"></video>`
              : reelFrames.length > 0
                ? `<div class="media-grid" style="grid-template-columns:repeat(2,1fr)">${reelFrames
                    .map(
                      (relPath, idx) => `<a class="media-thumb" href="${escapeHtml(relPath)}" target="_blank" rel="noopener noreferrer">
                        <img src="${escapeHtml(relPath)}" alt="Reel frame ${idx + 1}" loading="lazy" />
                        <span>scene-0${idx + 1}.png</span>
                      </a>`,
                    )
                    .join("")}</div>
                  <div class="meta">Vertical PNG frames ready (install ffmpeg / set <code>FFMPEG_PATH</code> to stitch MP4).</div>`
                : `<p class="meta">Run <code>npm run ops:media</code> to render Reel 01.</p>`
          }
          ${
            reelCaption
              ? `<pre class="draft" id="ig-reel-caption">${escapeHtml(reelCaption)}</pre>
                 <div class="action-stack"><button type="button" class="btn" data-copy-target="ig-reel-caption">Copy Reel Caption</button></div>`
              : ""
          }
        </div>
      </div>
    </section>

    <section class="panel" aria-labelledby="reddit-heading">
      <h2 id="reddit-heading">
        <span>03 / Reddit Community Help Queue (Zero-Link Value Replies)</span>
        <span class="badge-pill ${unapprovedReddit.length ? "warn" : "ok"}">${unapprovedReddit.length} Awaiting Review</span>
      </h2>
      ${
        redditQueue.length === 0
          ? "<p>No Reddit discussions queued. Run <code>npm run ops:reddit -- --offline-sample</code> or live <code>npm run ops:reddit</code>.</p>"
          : `<div class="cards">${redditQueue
              .slice(0, 8)
              .map(
                (item, idx) => `<article class="card">
              <div style="display:flex;justify-content:space-between;gap:8px;align-items:baseline">
                <h3>r/${escapeHtml(item.subreddit)} &mdash; ${escapeHtml(item.title)}</h3>
                <span class="badge-pill warn">Score ${Number(item.relevance_score ?? 0)}/100</span>
              </div>
              <div class="meta">Category: <strong>${escapeHtml(item.pain_category)}</strong> &middot; Approved: <strong>${item.human_approved ? "TRUE" : "FALSE"}</strong></div>
              <pre class="draft" id="reddit-msg-${idx}">${escapeHtml(item.reply_draft)}</pre>
              <div class="action-stack">
                <button type="button" class="btn" data-copy-target="reddit-msg-${idx}">Copy Reply</button>
                ${item.url ? `<a class="btn" href="${escapeHtml(item.url)}" target="_blank" rel="noopener noreferrer">Open Thread &nearr;</a>` : ""}
              </div>
            </article>`,
              )
              .join("")}</div>`
      }
    </section>

    <section class="panel" aria-labelledby="calendar-heading">
      <h2 id="calendar-heading">
        <span>04 / 30-Day Content &amp; Reel Calendar</span>
        <span class="badge-pill">${todaysPosts.length} Scheduled for ${escapeHtml(dateStr)}</span>
      </h2>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Day</th>
              <th>Date</th>
              <th>Channel</th>
              <th>Format</th>
              <th>Title &amp; Hook</th>
              <th>Status</th>
              <th>Human Approved</th>
            </tr>
          </thead>
          <tbody>
            ${calendarRows
              .map(
                (row) => `<tr class="${row.Date === dateStr ? "today" : ""}">
              <td><strong>${escapeHtml(row.Day)}</strong></td>
              <td>${escapeHtml(row.Date)}</td>
              <td><span class="badge-pill">${escapeHtml(row.Channel)}</span></td>
              <td>${escapeHtml(row.Format)}</td>
              <td><strong>${escapeHtml(row.Title)}</strong><br/><span style="color:var(--muted)">${escapeHtml(row.Hook)}</span></td>
              <td><span class="badge-pill">${escapeHtml(row.Status)}</span></td>
              <td><span class="badge-pill ${isCalendarApproved(row) ? "ok" : "warn"}">${escapeHtml(row.Approved_By_Human)}</span></td>
            </tr>`,
              )
              .join("")}
          </tbody>
        </table>
      </div>
    </section>
  </main>
  <script>
    document.addEventListener("click", async function (event) {
      var btn = event.target.closest("[data-copy-target]");
      if (!btn) return;
      var target = document.getElementById(btn.getAttribute("data-copy-target"));
      if (!target) return;
      var text = target.tagName === "TEXTAREA" ? target.value : target.textContent;
      var prev = btn.textContent;
      try {
        await navigator.clipboard.writeText(text);
        btn.textContent = "Copied!";
        btn.classList.add("copied");
        setTimeout(function () {
          btn.textContent = prev;
          btn.classList.remove("copied");
        }, 1600);
      } catch (_err) {
        btn.textContent = "Select & Ctrl+C";
        setTimeout(function () { btn.textContent = prev; }, 1600);
      }
    });
  </script>
</body>
</html>
`;
}

function defaultTierAmountInr(serviceTier) {
  const raw = String(serviceTier ?? "").toLowerCase();
  if (/memory|gift|keepsake/.test(raw)) return 2499;
  if (/e-?commerce|store|catalogue|custom|interactive|75/.test(raw)) return 75000;
  if (/launch|landing|essential|starter|14,999/.test(raw)) return 19999;
  return 45000;
}

function parseMoneyInput(totalAmount, serviceTier, explicitCurrency) {
  const rawStr = totalAmount === undefined || totalAmount === null ? "" : String(totalAmount).trim();
  const detectedCurrency =
    explicitCurrency && /^(USD|INR)$/i.test(String(explicitCurrency))
      ? String(explicitCurrency).toUpperCase()
      : /^\$|USD/i.test(rawStr)
        ? "USD"
        : "INR";

  const numericStr = rawStr.replace(/[^0-9.]/g, "");
  const numericAmount =
    numericStr && Number.isFinite(Number(numericStr)) && Number(numericStr) > 0
      ? Math.round(Number(numericStr))
      : detectedCurrency === "USD"
        ? 950
        : defaultTierAmountInr(serviceTier);

  const formatMoney = (value) => {
    const locale = detectedCurrency === "USD" ? "en-US" : "en-IN";
    const symbol = detectedCurrency === "USD" ? "$" : "₹";
    return `${symbol}${Math.round(value).toLocaleString(locale)}`;
  };

  return {
    currency: detectedCurrency,
    numericTotal: numericAmount,
    formatMoney,
  };
}

/**
 * Generate paired V3.3-styled Client Onboarding Checklist, Kickoff Brief, and
 * INR/USD Invoice Draft (.md + printable .html), strictly gated by founder approval.
 */
export function buildOnboardingDocuments({
  clientName = "Client Team",
  businessName = "Client Business",
  serviceTier = "Business Growth",
  totalAmount,
  advancePercent = 50,
  currency,
  dateStr = new Date().toISOString().slice(0, 10),
} = {}) {
  const tier = resolveTierConfig(serviceTier);
  const pct = Math.min(100, Math.max(10, Math.round(Number(advancePercent) || 50)));
  const balancePct = 100 - pct;
  const {
    currency: resolvedCurrency,
    numericTotal,
    formatMoney,
  } = parseMoneyInput(totalAmount, serviceTier, currency);

  const advanceAmount = Math.round((numericTotal * pct) / 100);
  const balanceAmount = numericTotal - advanceAmount;
  const formattedTotal = formatMoney(numericTotal);
  const formattedAdvance = formatMoney(advanceAmount);
  const formattedBalance = formatMoney(balanceAmount);
  const slug = slugify(businessName);
  const invoiceRef = `WBR-DRAFT-${dateStr.replaceAll("-", "")}-${slug.slice(0, 8).toUpperCase()}`;
  const approvalBanner = "DRAFT — REQUIRES FOUNDER APPROVAL BEFORE SENDING";

  const checklistItems = [
    "Brand Identity & Logo Files (SVG/PNG vector mark, brand colors, or existing style references)",
    "Domain & DNS Registrar Details (registrar name + confirmation of DNS handoff readiness at launch)",
    "Visual & Reference Benchmarks (2–3 admired websites, mood references, or product/work photographs)",
    "Core Offer & Copy Inputs (headline offer, service/product list, pricing/packages, FAQs, testimonials)",
    "Lead & Enquiry Destination (WhatsApp number, primary inbox email, and phone/booking routing)",
  ];

  const markdown = [
    `> **${approvalBanner}**`,
    "",
    `# WEBORA — CLIENT ONBOARDING PACK & INVOICE DRAFT: ${businessName}`,
    "",
    `- **Prepared For:** ${clientName} (${businessName})`,
    `- **Engagement Tier:** ${tier.label}`,
    `- **Kickoff Date:** ${dateStr}`,
    `- **Draft Invoice Reference:** \`${invoiceRef}\` (${resolvedCurrency})`,
    "",
    "---",
    "",
    "## 1. Kickoff Brief & Scope Confirmation",
    "",
    `Welcome aboard. This onboarding pack aligns our kickoff inputs, your **60-minute live preview** milestone, and the draft milestone invoice for **${businessName}** under the **${tier.label}** engagement.`,
    "",
    "### Included Deliverables",
    ...tier.deliverables.map((item) => `- ${item}`),
    "",
    "## 2. Kickoff Asset & Access Checklist",
    "",
    ...checklistItems.map((item) => `- [ ] ${item}`),
    "",
    "## 3. 60-Minute Preview & Delivery Timeline",
    "",
    "1. **Step 01 — Kickoff & Asset Handoff (0–15 min):** Confirm checklist inputs, primary conversion CTA, and visual direction.",
    "2. **Step 02 — First Live Preview (< 60 Minutes):** Once build work commences, receive a live custom preview URL within 60 minutes.",
    `3. **Step 03 — Collaborative Refinement & Mobile QA:** ${tier.defaultTimeline}.`,
    "4. **Step 04 — Final Sign-Off & Production Launch:** Complete responsive, SEO, and enquiry routing checks, settle completion milestone, and connect live domain.",
    "",
    "## 4. Itemized Invoice Draft",
    "",
    `> **${approvalBanner}**`,
    "",
    "| Line Item | Milestone Share | Amount | Due Trigger |",
    "| :--- | :---: | ---: | :--- |",
    `| Kickoff Advance — ${tier.label} | ${pct}% | **${formattedAdvance}** | Upon kickoff & scope confirmation |`,
    `| Launch Completion — ${tier.label} | ${balancePct}% | **${formattedBalance}** | Upon final preview approval prior to live DNS handover |`,
    `| **Total Engagement (${resolvedCurrency})** | **100%** | **${formattedTotal}** | |`,
    "",
    "---",
    "",
    "**WEBORA — Independent Web Design Studio**  ",
    "Web: https://webora.design · Email: kiratveersinghralhan@gmail.com · Phone / WhatsApp: +91 98148 00017",
    "",
  ].join("\n");

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Onboarding &amp; Invoice Draft — ${escapeHtml(businessName)} | WEBORA</title>
  <style>
    :root {
      --paper: #efebe3;
      --plinth: #f8f5ef;
      --ink: #14130f;
      --muted: #5c584f;
      --signal: #b3321a;
      --rule: rgba(20, 19, 15, 0.16);
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      background: var(--paper);
      color: var(--ink);
      font-family: "DM Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      line-height: 1.6;
      padding: 40px 20px;
    }
    .sheet {
      max-width: 880px;
      margin: 0 auto;
      background: var(--plinth);
      border: 1px solid var(--rule);
      border-radius: 6px;
      padding: 48px 52px;
    }
    .approval-banner {
      background: var(--signal);
      color: #f8f5ef;
      font-family: "Courier New", monospace;
      font-size: 12px;
      font-weight: 700;
      letter-spacing: 0.1em;
      padding: 10px 14px;
      border-radius: 3px;
      margin-bottom: 28px;
      text-transform: uppercase;
    }
    header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 24px;
      border-bottom: 1px solid var(--rule);
      padding-bottom: 22px;
      margin-bottom: 28px;
    }
    .wordmark {
      font-family: "Space Grotesk", Arial, sans-serif;
      font-size: 26px;
      font-weight: 600;
      letter-spacing: -0.04em;
    }
    .wordmark span { color: var(--signal); margin-left: 2px; }
    .eyebrow {
      font-family: "Courier New", monospace;
      font-size: 12px;
      letter-spacing: 0.12em;
      color: var(--muted);
      text-transform: uppercase;
    }
    h1 {
      font-family: "Space Grotesk", Arial, sans-serif;
      font-size: 32px;
      line-height: 1.12;
      letter-spacing: -0.04em;
      margin: 8px 0 18px;
    }
    h2 {
      font-family: "Space Grotesk", Arial, sans-serif;
      font-size: 20px;
      letter-spacing: -0.02em;
      margin: 30px 0 12px;
      padding-top: 18px;
      border-top: 1px solid var(--rule);
    }
    .meta-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 14px 24px;
      background: var(--paper);
      padding: 18px 22px;
      border-radius: 4px;
      border-left: 3px solid var(--signal);
    }
    .meta-grid small {
      display: block;
      font-family: "Courier New", monospace;
      font-size: 11px;
      letter-spacing: 0.08em;
      color: var(--muted);
      text-transform: uppercase;
    }
    ul.checklist { list-style: none; padding-left: 0; }
    ul.checklist li {
      padding: 8px 12px;
      margin-bottom: 8px;
      background: var(--paper);
      border: 1px solid var(--rule);
      border-radius: 4px;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      margin-top: 12px;
      font-size: 14px;
    }
    th, td {
      text-align: left;
      padding: 12px 14px;
      border-bottom: 1px solid var(--rule);
    }
    th {
      font-family: "Courier New", monospace;
      font-size: 11px;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: var(--muted);
      background: var(--paper);
    }
    tr.total-row td {
      font-weight: 700;
      font-size: 16px;
      border-top: 2px solid var(--ink);
      background: var(--paper);
    }
    footer {
      margin-top: 38px;
      padding-top: 18px;
      border-top: 1px solid var(--rule);
      display: flex;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 12px;
      font-size: 13px;
      color: var(--muted);
    }
    @media print {
      body { background: #fff; padding: 0; }
      .sheet { border: 0; padding: 24px; max-width: none; }
      .approval-banner { border: 1px solid var(--signal); }
    }
  </style>
</head>
<body>
  <article class="sheet">
    <div class="approval-banner">${escapeHtml(approvalBanner)}</div>
    <header>
      <div>
        <div class="wordmark">webora<span>&#10035;</span></div>
        <div class="eyebrow">Client Onboarding Pack &amp; Milestone Invoice Draft</div>
      </div>
      <div class="eyebrow">Ref: ${escapeHtml(invoiceRef)}<br/>Date: ${escapeHtml(dateStr)}</div>
    </header>

    <div class="eyebrow">Kickoff &amp; Billing Summary</div>
    <h1>${escapeHtml(businessName)}</h1>

    <section class="meta-grid" aria-label="Onboarding metadata">
      <div><small>Client Contact</small><strong>${escapeHtml(clientName)}</strong></div>
      <div><small>Engagement Scope</small><strong>${escapeHtml(tier.label)}</strong></div>
      <div><small>Total Investment (${escapeHtml(resolvedCurrency)})</small><strong>${escapeHtml(formattedTotal)}</strong></div>
      <div><small>Milestone Split</small><strong>${pct}% Kickoff / ${balancePct}% Launch</strong></div>
    </section>

    <h2>01 / Kickoff Asset &amp; Access Checklist</h2>
    <ul class="checklist">
      ${checklistItems.map((item) => `<li>&#9744; ${escapeHtml(item)}</li>`).join("\n      ")}
    </ul>

    <h2>02 / 60-Minute Live Preview &amp; Delivery Timeline</h2>
    <ol>
      <li><strong>Kickoff &amp; Brief Lock (0&ndash;15 min):</strong> Confirm offer hierarchy, brand assets, and primary conversion CTA.</li>
      <li><strong>First Live Preview (&lt; 60 Minutes):</strong> Review a working custom preview within 60 minutes of build start.</li>
      <li><strong>Refinement &amp; Mobile QA:</strong> ${escapeHtml(tier.defaultTimeline)}.</li>
      <li><strong>Final Sign-Off &amp; DNS Handover:</strong> Complete launch verification and connect production domain.</li>
    </ol>

    <h2>03 / Itemized Invoice Draft (${escapeHtml(invoiceRef)})</h2>
    <table>
      <thead>
        <tr>
          <th>Milestone Description</th>
          <th>Share</th>
          <th>Due Trigger</th>
          <th style="text-align:right">Amount</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>Kickoff Advance &mdash; ${escapeHtml(tier.label)}</td>
          <td>${pct}%</td>
          <td>Upon kickoff &amp; scope confirmation</td>
          <td style="text-align:right"><strong>${escapeHtml(formattedAdvance)}</strong></td>
        </tr>
        <tr>
          <td>Launch Completion &mdash; ${escapeHtml(tier.label)}</td>
          <td>${balancePct}%</td>
          <td>Upon final preview sign-off prior to live DNS launch</td>
          <td style="text-align:right"><strong>${escapeHtml(formattedBalance)}</strong></td>
        </tr>
        <tr class="total-row">
          <td colspan="3">Total Engagement (${escapeHtml(resolvedCurrency)})</td>
          <td style="text-align:right">${escapeHtml(formattedTotal)}</td>
        </tr>
      </tbody>
    </table>

    <footer>
      <span>WEBORA &middot; https://webora.design</span>
      <span>kiratveersinghralhan@gmail.com &middot; +91 98148 00017</span>
    </footer>
  </article>
</body>
</html>
`;

  return {
    slug,
    invoiceRef,
    tierLabel: tier.label,
    currency: resolvedCurrency,
    formattedTotal,
    formattedAdvance,
    formattedBalance,
    markdown,
    html,
  };
}

function nextIsoDate(dateStr) {
  const [y, m, d] = String(dateStr)
    .split("-")
    .map((n) => Number(n));
  if (!y || !m || !d) return "";
  const dt = new Date(Date.UTC(y, m - 1, d + 1));
  return dt.toISOString().slice(0, 10);
}

/**
 * Format the end-of-day Evening Performance & Pipeline Digest Markdown report.
 */
export function buildEveningDigest({
  dateStr,
  calendarRows = [],
  leads = [],
  redditQueue = [],
  auditLogEntries = [],
} = {}) {
  const tomorrowStr = nextIsoDate(dateStr);
  const isApprovedRow = (row) =>
    String(row.Approved_By_Human ?? "").toUpperCase() === "TRUE";

  const todaysCalendar = calendarRows.filter((row) => row.Date === dateStr);
  const todaysPublished = todaysCalendar.filter(
    (row) => row.Status === "PUBLISHED",
  );
  const todaysLogs = auditLogEntries.filter(
    (entry) =>
      entry.dateStr === dateStr ||
      String(entry.timestamp ?? "").startsWith(dateStr),
  );

  const tomorrowsCalendar = calendarRows.filter(
    (row) => row.Date === tomorrowStr,
  );

  const stageCounts = leads.reduce((acc, lead) => {
    const stage = lead.pipeline_stage || "DISCOVERED";
    acc[stage] = (acc[stage] || 0) + 1;
    return acc;
  }, {});

  const unapprovedLeads = leads.filter(
    (lead) => !lead.human_approved && Number(lead.lead_score ?? 0) >= 50,
  );
  const approvedLeads = leads.filter((lead) => Boolean(lead.human_approved));
  const unapprovedReddit = redditQueue.filter((item) => !item.human_approved);
  const unapprovedTomorrowPosts = tomorrowsCalendar.filter(
    (row) => !isApprovedRow(row) && row.Status !== "PUBLISHED",
  );

  const lines = [
    `# WEBORA — EVENING PERFORMANCE & PIPELINE DIGEST (${dateStr})`,
    "",
    `> **End-of-Day Closeout:** Consolidated summary across content execution, CRM pipeline movement, tomorrow's schedule (\`${tomorrowStr}\`), and pending founder approvals.`,
    "",
    "## 1. Today's Execution Summary",
    "",
    `- **Scheduled Content Slots Today (${dateStr}):** **${todaysCalendar.length}** (**${todaysPublished.length}** published, **${todaysCalendar.length - todaysPublished.length}** draft/queued)`,
    `- **Publisher Gate Checks Logged Today:** **${todaysLogs.length}** (${todaysLogs.filter((e) => e.ready).length} ready, ${todaysLogs.filter((e) => !e.ready).length} blocked by safety gates)`,
    `- **Reddit Community Help Queue Total:** **${redditQueue.length}** value-first drafts tracked`,
  ];

  if (todaysCalendar.length > 0) {
    for (const slot of todaysCalendar) {
      lines.push(
        `  - Day ${slot.Day} (${slot.Channel} · ${slot.Format}): *${slot.Title}* — Status: \`${slot.Status}\` | Human Approved: \`${slot.Approved_By_Human}\``,
      );
    }
  }

  lines.push("", "## 2. Pipeline & Approval Delta", "");
  const stageBreakdown =
    Object.keys(stageCounts).length > 0
      ? Object.entries(stageCounts)
          .map(([stage, count]) => `${stage}: **${count}**`)
          .join(" · ")
      : "No CRM leads tracked yet";

  lines.push(
    `- **Total CRM Leads:** **${leads.length}** (${stageBreakdown})`,
    `- **Human-Approved Outreach Records:** **${approvedLeads.length}**`,
    `- **Qualified Leads Pending Founder Review:** **${unapprovedLeads.length}**`,
    `- **Reddit Replies Pending Founder Review:** **${unapprovedReddit.length}**`,
    "",
    `## 3. Tomorrow's Scheduled Content (${tomorrowStr})`,
    "",
  );

  if (tomorrowsCalendar.length === 0) {
    lines.push(`- No content slots scheduled on \`${tomorrowStr}\`.`);
  } else {
    for (const row of tomorrowsCalendar) {
      lines.push(
        `- **Day ${row.Day} — ${row.Channel} (${row.Format}):** **${row.Title}**`,
        `  - **Hook:** "${row.Hook}"`,
        `  - **Asset:** \`${row.Asset_Path}\` | **Status:** \`${row.Status}\` | **Approved_By_Human:** \`${row.Approved_By_Human}\``,
      );
    }
  }

  lines.push("", "## 4. Pending Founder Decisions", "");
  if (
    unapprovedTomorrowPosts.length === 0 &&
    unapprovedLeads.length === 0 &&
    unapprovedReddit.length === 0
  ) {
    lines.push("- All queued content, outreach, and community items are reviewed.");
  } else {
    if (unapprovedTomorrowPosts.length > 0) {
      lines.push(
        `- **Approve Tomorrow's Content (${unapprovedTomorrowPosts.length}):** Verify final asset render and flip \`Approved_By_Human = TRUE\` in \`30-DAY-CONTENT-TRACKER.csv\` for Day ${unapprovedTomorrowPosts.map((r) => r.Day).join(", ")}.`,
      );
    }
    if (unapprovedLeads.length > 0) {
      lines.push(
        `- **Review Diagnostic Lead Drafts (${unapprovedLeads.length}):** Top pending prospects: ${unapprovedLeads
          .slice(0, 3)
          .map((l) => `*${l.business_name}* (${l.lead_score}/100)`)
          .join(", ")}.`,
      );
    }
    if (unapprovedReddit.length > 0) {
      lines.push(
        `- **Review Reddit Community Drafts (${unapprovedReddit.length}):** Inspect \`REDDIT-REVIEW-${dateStr}.md\` before posting any manual replies.`,
      );
    }
  }

  lines.push("");
  return lines.join("\n");
}

/**
 * Build the Meta Graph API Instagram Audio search/trending endpoint URL.
 */
export function buildIgAudioQueryUrl({
  version = "v26.0",
  igUserId = "",
  accessToken = "",
  query = "",
  audioType = "TRENDING",
} = {}) {
  const cleanVersion = String(version || "v26.0").trim();
  const params = new URLSearchParams();
  if (igUserId) params.set("user_id", String(igUserId).trim());
  if (accessToken) params.set("access_token", String(accessToken).trim());
  if (query && String(query).trim()) {
    params.set("q", String(query).trim());
  } else if (audioType) {
    params.set("type", String(audioType).trim());
  }
  return `https://graph.facebook.com/${encodeURIComponent(cleanVersion)}/ig_audio?${params.toString()}`;
}

/**
 * Build the payload for creating a resumable Instagram Reel media container,
 * optionally attaching an authorized audio_id and Trial Reel params.
 */
export function buildIgReelContainerPayload({
  caption = "",
  shareToFeed = true,
  audioId = "",
  isTrial = false,
  graduationStrategy = "MANUAL",
} = {}) {
  const payload = {
    media_type: "REELS",
    upload_type: "resumable",
    caption: String(caption ?? ""),
    share_to_feed: Boolean(shareToFeed),
  };
  if (audioId && String(audioId).trim()) {
    payload.audio_id = String(audioId).trim();
  }
  if (isTrial) {
    payload.trial_params = {
      graduation_strategy: String(graduationStrategy || "MANUAL").trim(),
    };
  }
  return payload;
}

/**
 * Build YouTube Data API v3 Shorts metadata ensuring #Shorts tagging and
 * safe draft defaults (forcing privacyStatus="private" when publishAt is set).
 */
export function buildYoutubeShortMetadata({
  title = "Webora Short",
  description = "",
  tags = [],
  privacyStatus = "private",
  publishAt = "",
} = {}) {
  const cleanTitleBase = String(title || "Webora Short").trim();
  const hasShortsInTitle = /#shorts\b/i.test(cleanTitleBase);
  const fullTitle = hasShortsInTitle
    ? cleanTitleBase.slice(0, 100)
    : `${cleanTitleBase.slice(0, 91)} #Shorts`;

  const cleanDesc = String(description ?? "").trim();
  const fullDesc = /#shorts\b/i.test(cleanDesc)
    ? cleanDesc
    : cleanDesc
      ? `${cleanDesc}\n\n#Shorts`
      : "#Shorts";

  const allowedPrivacy = new Set(["private", "unlisted", "public"]);
  const normalizedPrivacy = allowedPrivacy.has(String(privacyStatus).toLowerCase())
    ? String(privacyStatus).toLowerCase()
    : "private";
  const cleanPublishAt = String(publishAt ?? "").trim();
  const resolvedPrivacy = cleanPublishAt ? "private" : normalizedPrivacy;

  const normalizedTags = Array.isArray(tags)
    ? [...new Set([...tags.map((t) => String(t).trim()).filter(Boolean), "Shorts"])]
    : ["Shorts"];

  return {
    snippet: {
      title: fullTitle,
      description: fullDesc,
      tags: normalizedTags,
      categoryId: "28",
    },
    status: {
      privacyStatus: resolvedPrivacy,
      selfDeclaredMadeForKids: false,
      ...(cleanPublishAt ? { publishAt: cleanPublishAt } : {}),
    },
  };
}

/**
 * Return safe boolean presence hints for social/storage credentials — NEVER echoes secret values.
 */
export function formatMetaTokenHint(env = {}) {
  const graphVersion = String(env.META_GRAPH_VERSION || "v26.0").trim();
  const hasIgUserId = Boolean(
    (env.META_IG_USER_ID || env.IG_USER_ID || "").trim(),
  );
  const hasMetaPageId = Boolean(String(env.META_PAGE_ID || "").trim());
  const hasMetaToken = Boolean(
    (env.META_PAGE_ACCESS_TOKEN || env.META_GRAPH_ACCESS_TOKEN || "").trim(),
  );
  const hasSupabaseStorage = Boolean(
    String(env.SUPABASE_URL || "").trim() &&
      String(env.SUPABASE_SERVICE_ROLE_KEY || "").trim(),
  );
  const hasYoutubeOauth = Boolean(
    String(env.YOUTUBE_ACCESS_TOKEN || "").trim() ||
      (String(env.YOUTUBE_CLIENT_ID || "").trim() &&
        String(env.YOUTUBE_CLIENT_SECRET || "").trim() &&
        String(env.YOUTUBE_REFRESH_TOKEN || "").trim()),
  );

  return {
    graphVersion,
    hasIgUserId,
    hasMetaPageId,
    hasMetaToken,
    hasSupabaseStorage,
    hasYoutubeOauth,
  };
}

/**
 * Map a local PNG carousel slide path to its converted JPEG output path.
 */
export function resolveJpegCarouselOutputPath(inputPath) {
  const clean = String(inputPath ?? "").trim();
  if (!clean || !/\.(png|jpe?g|webp)$/i.test(clean)) {
    throw new Error(
      `Invalid carousel image path "${clean}". Expected .png, .jpg, .jpeg, or .webp.`,
    );
  }
  return clean.replace(/\.(png|jpe?g|webp)$/i, ".jpg");
}
