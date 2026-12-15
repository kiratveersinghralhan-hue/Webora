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

/**
 * Extract technical, SEO, mobile, and conversion signals from raw HTML and HTTP metadata.
 */
export function analyzeHtmlSignals(html, responseMeta = {}) {
  const source = String(html ?? "");
  const status = Number(responseMeta.status ?? (source ? 200 : 0));
  const fetchError = responseMeta.fetchError
    ? String(responseMeta.fetchError)
    : "";
  const reachable = !fetchError && status >= 200 && status < 400;
  const finalUrl = String(responseMeta.finalUrl ?? "");
  const isHttps = finalUrl
    ? /^https:\/\//i.test(finalUrl)
    : Boolean(responseMeta.isHttps);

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
    /(?:wa\.me\/|api\.whatsapp\.com|whatsapp\.com\/send)/i.test(source);
  const hasPhoneOrEmailCta = /(?:href=["'](?:tel:|mailto:))/i.test(source);
  const hasFormElement = /<form\b/i.test(source);
  const hasBookingOrEnquiryCta =
    hasFormElement ||
    /(?:book\s+(?:now|an?\s+appointment|consultation)|get\s+a\s+quote|request\s+(?:a\s+)?quote|start\s+a\s+project|enquire\s+now|schedule\s+a\s+call|calendly\.com|add\s+to\s+cart)/i.test(
      source,
    );
  const hasAnyConversionCta =
    hasWhatsappCta || hasBookingOrEnquiryCta || hasPhoneOrEmailCta;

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
  const hasWebsiteUrl = Boolean(normalizeDomain(prospect.website_url));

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
      `Public website (${normalizeDomain(prospect.website_url)}) is unreachable or returning an error`,
    );
  } else {
    if (!signals.isHttps) {
      score += 18;
      problems.push("Website loads over insecure HTTP (browser 'Not Secure' warning)");
    }
    if (!signals.hasViewport) {
      score += 24;
      problems.push("Missing mobile viewport tag (desktop layout shrinks on smartphones)");
    }
    if (!signals.hasBookingOrEnquiryCta && !signals.hasWhatsappCta) {
      score += 22;
      problems.push("No direct online enquiry form, booking button, or WhatsApp CTA");
    } else if (!signals.hasBookingOrEnquiryCta) {
      score += 10;
      problems.push("No structured on-page enquiry or booking form alongside contact links");
    }
    if (!signals.hasTitle || !signals.hasMetaDescription) {
      score += 12;
      problems.push("Incomplete Google search metadata (title or meta description missing)");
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
  const recommended_service = chooseRecommendedService(
    prospect.industry,
    problems,
    hasWebsiteUrl && signals.reachable,
  );

  const primaryObservation =
    problems.length > 0
      ? problems[0].charAt(0).toLowerCase() + problems[0].slice(1)
      : "an opportunity to sharpen your online enquiry flow";

  const draftBody =
    problems.length > 0
      ? `Hi ${cleanName} team — I visited your online presence while reviewing ${prospect.industry || "local"} businesses${prospect.location ? ` in ${prospect.location}` : ""} and noticed ${primaryObservation}. At Webora (https://webora.design), we design fast, mobile-first ${recommended_service.toLowerCase()} built around clear customer enquiries—and once we discuss a quick brief, we show your first live preview in under 60 minutes with same-day completion. Happy to share two concrete layout suggestions if useful.`
      : `Hi ${cleanName} team — reviewed your website and liked how cleanly it runs. If you ever plan a seasonal landing page or interactive product showcase, Webora (https://webora.design) delivers a custom live preview in under 60 minutes once we discuss your brief.`;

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
        notes: prev.notes || incoming.notes || "",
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
