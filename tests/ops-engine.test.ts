import { describe, expect, it } from "vitest";
import {
  parseCsv,
  stringifyCsv,
  normalizeDomain,
  analyzeHtmlSignals,
  scoreLead,
  deduplicateLeads,
  buildDailyBrief,
  scoreRedditPost,
  evaluatePublishReadiness,
  buildProposalDocuments,
  buildOpsDashboardHtml,
} from "../scripts/ops/ops-core.mjs";

describe("ops-core: domain normalization and CSV round-trip", () => {
  it("normalizes URLs, strips www/paths/queries, and rejects invalid hosts", () => {
    expect(normalizeDomain("https://www.GlossBossAutomotive.online/book?ref=ig#top")).toBe(
      "glossbossautomotive.online",
    );
    expect(normalizeDomain("HTTP://HarvesterParts.in/")).toBe("harvesterparts.in");
    expect(normalizeDomain("www.studiovana.example/portfolio")).toBe(
      "studiovana.example",
    );
    expect(normalizeDomain("")).toBe("");
    expect(normalizeDomain("mailto:hello@example.com")).toBe("");
    expect(normalizeDomain("not a domain")).toBe("");
  });

  it("parses and serializes RFC-4180 CSV fields containing commas and quotes", () => {
    const csv = stringifyCsv(
      [
        {
          business_name: 'Studio "Vana", Interiors',
          location: "New Delhi, IN",
        },
      ],
      ["business_name", "location"],
    );
    const parsed = parseCsv(csv);
    expect(parsed).toEqual([
      {
        business_name: 'Studio "Vana", Interiors',
        location: "New Delhi, IN",
      },
    ]);
  });
});

describe("ops-core: HTML signal analysis and lead scoring", () => {
  it("scores a healthy HTTPS mobile-ready site with clear CTAs low (non-broken)", () => {
    const html = `<!doctype html><html><head>
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <title>Apex Dental Clinic — Implants & Family Dentistry</title>
      <meta name="description" content="Modern dental care in Chandigarh with direct online appointment booking and emergency consultations." />
    </head><body>
      <a href="https://wa.me/919800000000">Book on WhatsApp</a>
      <form action="/book"><button>Book Appointment</button></form>
    </body></html>`;

    const signals = analyzeHtmlSignals(html, {
      status: 200,
      finalUrl: "https://apexdental.in/",
      latencyMs: 320,
    });
    expect(signals.reachable).toBe(true);
    expect(signals.isHttps).toBe(true);
    expect(signals.hasViewport).toBe(true);
    expect(signals.hasTitle).toBe(true);
    expect(signals.hasMetaDescription).toBe(true);
    expect(signals.hasWhatsappCta).toBe(true);
    expect(signals.hasBookingOrEnquiryCta).toBe(true);

    const scored = scoreLead(signals, {
      business_name: "Apex Dental Clinic",
      website_url: "https://apexdental.in",
      industry: "Health / beauty",
      public_contact: "care@apexdental.in",
    });
    expect(scored.lead_score).toBeLessThan(40);
    expect(scored.identified_problem).toContain("healthy");
  });

  it("flags insecure HTTP, missing viewport, missing metadata, and missing CTAs with a tailored 60-minute preview outreach draft", () => {
    const legacyHtml = `<html><head><title>Home</title></head><body><h1>Welcome to our factory</h1></body></html>`;
    const signals = analyzeHtmlSignals(legacyHtml, {
      status: 200,
      finalUrl: "http://ludhiana-forgings.example/",
      latencyMs: 3100,
    });
    expect(signals.isHttps).toBe(false);
    expect(signals.hasViewport).toBe(false);
    expect(signals.hasTitle).toBe(false);
    expect(signals.hasMetaDescription).toBe(false);
    expect(signals.hasAnyConversionCta).toBe(false);
    expect(signals.isSlow).toBe(true);

    const scored = scoreLead(signals, {
      business_name: "EXAMPLE_DO_NOT_SEND — Ludhiana Precision Forgings",
      website_url: "http://ludhiana-forgings.example",
      industry: "Manufacturing / B2B",
      location: "Ludhiana, IN",
      public_contact: "sales@ludhiana-forgings.example",
    });
    expect(scored.lead_score).toBeGreaterThanOrEqual(85);
    expect(scored.lead_score).toBeLessThanOrEqual(100);
    expect(scored.recommended_service).toBe("E-commerce");
    expect(scored.identified_problem).toContain("insecure HTTP");
    expect(scored.identified_problem).toContain("Missing mobile viewport");
    expect(scored.outreach_draft).toMatch(/^\[EXAMPLE_DO_NOT_SEND\]/);
    expect(scored.outreach_draft).toContain("under 60 minutes");
    expect(scored.outreach_draft).toContain("https://webora.design");
  });
});

describe("ops-core: deduplication and daily briefing generation", () => {
  it("deduplicates by normalized domain while preserving human_approved and advanced pipeline stages", () => {
    const existing = [
      {
        id: "11111111-1111-4111-8111-111111111111",
        created_at: "2026-12-10T10:00:00.000Z",
        business_name: "Crestview Dental",
        website_url: "https://www.crestview.example/",
        lead_score: 76,
        identified_problem: "Missing booking form",
        recommended_service: "Business websites",
        pipeline_stage: "CONTACTED",
        human_approved: true,
        outreach_draft: "Approved custom message sent on Dec 11.",
      },
    ];
    const incoming = [
      {
        business_name: "Crestview Dental Studio",
        website_url: "http://crestview.example/contact",
        lead_score: 84,
        identified_problem: "Missing mobile viewport",
        recommended_service: "Website redesign",
        outreach_draft: "Auto-generated replacement draft",
      },
      {
        business_name: "New Studio Vana",
        website_url: "https://studiovana.example",
        lead_score: 72,
        identified_problem: "No enquiry form",
        recommended_service: "Business websites",
        outreach_draft: "Fresh draft for Vana",
      },
    ];

    const merged = deduplicateLeads(existing, incoming);
    expect(merged).toHaveLength(2);
    const crestview = merged.find((l) => l.normalized_domain === "crestview.example")!;
    expect(crestview.id).toBe("11111111-1111-4111-8111-111111111111");
    expect(crestview.pipeline_stage).toBe("CONTACTED");
    expect(crestview.human_approved).toBe(true);
    expect(crestview.outreach_draft).toBe("Approved custom message sent on Dec 11.");

    const vana = merged.find((l) => l.normalized_domain === "studiovana.example")!;
    expect(vana.human_approved).toBe(false);
    expect(vana.pipeline_stage).toBe("QUALIFIED");
  });

  it("formats all 4 required executive sections in buildDailyBrief", () => {
    const report = buildDailyBrief({
      dateStr: "2026-12-16",
      calendarRows: [
        {
          Day: "1",
          Date: "2026-12-16",
          Channel: "INSTAGRAM",
          Format: "REEL",
          Title: "First Preview in 60 Minutes — Live the Same Day",
          Hook: "Most agencies take six weeks.",
          Asset_Path: "D:/Development/Webora/marketing/reels/reel-01.mp4",
          Status: "DRAFT",
          Approved_By_Human: "FALSE",
          Notes: "Reel 01 launch",
        },
      ],
      leads: [
        {
          business_name: "EXAMPLE_DO_NOT_SEND — Studio Vana",
          website_url: "https://studiovana.example",
          lead_score: 80,
          pipeline_stage: "QUALIFIED",
          recommended_service: "Website redesign",
          identified_problem: "Missing mobile viewport",
          outreach_draft: "[EXAMPLE_DO_NOT_SEND] Hi Studio Vana team...",
          human_approved: false,
          next_followup_at: "2026-12-16",
        },
      ],
      enquiries: [],
      syncStatus: "LOCAL_CRM_ONLY",
    });

    expect(report).toContain("## 1. Action Required (Human Approval Queue)");
    expect(report).toContain("## 2. Today's Content & Reel Execution");
    expect(report).toContain("## 3. Lead Pipeline & Follow-Ups");
    expect(report).toContain("## 4. System Health");
    expect(report).toContain("First Preview in 60 Minutes");
    expect(report).toContain("Studio Vana");
    expect(report).toContain("LOCAL_CRM_ONLY");
  });
});

describe("ops-core: Reddit community scout scoring and safety filtering", () => {
  it("scores genuine conversion/website help requests high with zero-link advice and human_approved = false", () => {
    const scored = scoreRedditPost({
      id: "t3_abc123",
      subreddit: "IndianStartups",
      title: "Getting 350 clicks/week to our D2C landing page but zero enquiries — feedback?",
      selftext:
        "Visitors bounce on mobile within seconds without clicking our contact button. How should we restructure above the fold?",
      locked: false,
      over_18: false,
    });

    expect(scored.skip).toBe(false);
    expect(scored.relevance_score).toBeGreaterThanOrEqual(70);
    expect(scored.pain_category).toBe("CONVERSION_DROP");
    expect(scored.human_approved).toBe(false);
    expect(scored.reply_draft.length).toBeGreaterThan(80);
    expect(scored.reply_draft).not.toMatch(/https?:\/\/|webora\.design/i);
  });

  it("skips self-promotional vendor threads and locked or removed posts", () => {
    const selfPromo = scoreRedditPost({
      title: "[For Hire] We build websites and landing pages — DM me for quotes",
      selftext: "My web design agency offers cheap packages.",
    });
    expect(selfPromo.skip).toBe(true);
    expect(selfPromo.skip_reason).toBe("self_promotion_or_vendor_pitch");

    const lockedPost = scoreRedditPost({
      title: "Need website redesign feedback",
      selftext: "Please review my store.",
      locked: true,
    });
    expect(lockedPost.skip).toBe(true);
    expect(lockedPost.skip_reason).toBe("locked_removed_or_empty");
  });
});

describe("ops-core: social publisher pre-flight approval gate", () => {
  const approvedReelRow = {
    Day: "1",
    Date: "2026-12-16",
    Channel: "INSTAGRAM",
    Format: "REEL",
    Title: "First Preview in 60 Minutes",
    Hook: "Most agencies take six weeks.",
    Asset_Path: "D:/Development/Webora/marketing/reels/reel-01.mp4",
    Status: "APPROVED",
    Approved_By_Human: "TRUE",
  };

  it("strictly blocks unapproved posts, DRAFT status, missing local assets, missing API credentials, and manual-only platforms", () => {
    expect(
      evaluatePublishReadiness(
        { ...approvedReelRow, Approved_By_Human: "FALSE" },
        { assetExists: true, hasMetaCreds: true, hasYoutubeCreds: true },
      ),
    ).toEqual({
      ready: false,
      reason: "Blocked: Approved_By_Human must be explicitly set to TRUE",
    });

    expect(
      evaluatePublishReadiness(
        { ...approvedReelRow, Status: "DRAFT" },
        { assetExists: true, hasMetaCreds: true },
      ).ready,
    ).toBe(false);

    expect(
      evaluatePublishReadiness(approvedReelRow, {
        assetExists: false,
        hasMetaCreds: true,
      }).ready,
    ).toBe(false);

    expect(
      evaluatePublishReadiness(approvedReelRow, {
        assetExists: true,
        hasMetaCreds: false,
      }).ready,
    ).toBe(false);

    expect(
      evaluatePublishReadiness(
        { ...approvedReelRow, Channel: "REDDIT" },
        { assetExists: true, hasMetaCreds: true, hasYoutubeCreds: true },
      ).ready,
    ).toBe(false);
  });

  it("allows publishing only when human approval, status, local media file, and platform credentials are all verified", () => {
    const igReady = evaluatePublishReadiness(approvedReelRow, {
      assetExists: true,
      hasMetaCreds: true,
    });
    expect(igReady.ready).toBe(true);

    const ytReady = evaluatePublishReadiness(
      { ...approvedReelRow, Channel: "YOUTUBE_SHORTS", Status: "SCHEDULED" },
      { assetExists: true, hasYoutubeCreds: true },
    );
    expect(ytReady.ready).toBe(true);
  });
});

describe("ops-core: commercial proposal generator and V3.3 visual ops console", () => {
  it("generates founder-approval-gated Markdown and V3.3 printable HTML proposals with 60-minute preview workflow and 50/50 milestones", () => {
    const result = buildProposalDocuments({
      clientName: "Aarav Mehta",
      businessName: "EXAMPLE_DO_NOT_SEND — Studio Vana Interiors",
      websiteUrl: "https://studiovana.example",
      serviceTier: "Business Growth",
      identifiedProblem: "Missing mobile viewport and structured consultation enquiry flow.",
      dateStr: "2026-12-16",
    });

    expect(result.slug).toBe("sample-studio-vana-interiors");
    expect(result.resolvedPriceRange).toContain("₹35,000");
    expect(result.markdown).toContain("DRAFT — REQUIRES FOUNDER APPROVAL BEFORE SENDING");
    expect(result.markdown).toContain("60 minutes");
    expect(result.markdown).toContain("50% Kickoff Milestone");
    expect(result.html).toContain("DRAFT — REQUIRES FOUNDER APPROVAL BEFORE SENDING");
    expect(result.html).toContain("#efebe3");
    expect(result.html).toContain("#14130f");
    expect(result.html).toContain("#b3321a");
  });

  it("renders a self-contained V3.3 HTML dashboard escaping untrusted strings and embedding zero secrets", () => {
    const html = buildOpsDashboardHtml({
      dateStr: "2026-12-16",
      calendarRows: [
        {
          Day: "1",
          Date: "2026-12-16",
          Channel: "INSTAGRAM",
          Format: "REEL",
          Title: "Reel 01",
          Hook: "60-minute preview",
          Asset_Path: "reels/reel-01.mp4",
          Status: "DRAFT",
          Approved_By_Human: "FALSE",
        },
      ],
      leads: [
        {
          business_name: "Studio <Vana>",
          website_url: "https://studiovana.example",
          lead_score: 82,
          pipeline_stage: "QUALIFIED",
          recommended_service: "Website redesign",
          identified_problem: "Missing viewport",
          outreach_draft: "Hi Studio Vana",
          human_approved: false,
        },
      ],
      redditQueue: [
        {
          id: "t3_1",
          subreddit: "smallbusiness",
          title: "Need website help",
          skip: false,
          skip_reason: "",
          relevance_score: 88,
          pain_category: "CONVERSION_DROP",
          reply_draft: "Focus above the fold.",
          human_approved: false,
        },
      ],
      proposals: ["PROPOSAL-sample-studio-vana-2026-12-16.md"],
      syncStatus: "LOCAL_CRM_ONLY",
    });

    expect(html).toContain("Visual Operations Console");
    expect(html).toContain("#efebe3");
    expect(html).toContain("#14130f");
    expect(html).toContain("#b3321a");
    expect(html).toContain("Studio &lt;Vana&gt;");
    expect(html).not.toContain("Studio <Vana>");
    expect(html).not.toMatch(/SUPABASE_SERVICE_ROLE_KEY|META_GRAPH_ACCESS_TOKEN|YOUTUBE_ACCESS_TOKEN/);
  });
});
