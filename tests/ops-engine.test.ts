import { describe, expect, it } from "vitest";
import {
  parseCsv,
  stringifyCsv,
  normalizeDomain,
  analyzeHtmlSignals,
  detectFreeSubdomain,
  mergeContactPageSignals,
  extractIndianPhoneDigits,
  extractEmailAddress,
  buildOutreachLinks,
  scoreLead,
  deduplicateLeads,
  buildDailyBrief,
  scoreRedditPost,
  evaluatePublishReadiness,
  buildProposalDocuments,
  buildOpsDashboardHtml,
  buildOnboardingDocuments,
  buildEveningDigest,
  buildIgAudioQueryUrl,
  buildIgReelContainerPayload,
  buildYoutubeShortMetadata,
  formatMetaTokenHint,
  resolveJpegCarouselOutputPath,
} from "../scripts/ops/ops-core.mjs";
import {
  DEFAULT_INTRO_PATH,
  resolveFfmpegPath,
  resolveIntroOptions,
} from "../scripts/ops/media-renderer.mjs";
import {
  PREVIEW_SPECS,
  buildClientPreviewHtml,
} from "../scripts/ops/preview-builder.mjs";
import { auditWithFallback } from "../scripts/ops/lead-auditor.mjs";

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

describe("ops-core: client onboarding/invoice drafts and evening digest", () => {
  it("builds INR and USD onboarding packs with kickoff checklist, 60-minute timeline, milestone split, and approval banner", () => {
    const inrPack = buildOnboardingDocuments({
      clientName: "Riya Sharma",
      businessName: "EXAMPLE_DO_NOT_SEND — Crestview Dental Studio",
      serviceTier: "Business Growth",
      totalAmount: 45000,
      advancePercent: 50,
      dateStr: "2026-12-20",
    });

    expect(inrPack.currency).toBe("INR");
    expect(inrPack.formattedTotal).toBe("₹45,000");
    expect(inrPack.formattedAdvance).toBe("₹22,500");
    expect(inrPack.formattedBalance).toBe("₹22,500");
    expect(inrPack.markdown).toContain("DRAFT — REQUIRES FOUNDER APPROVAL BEFORE SENDING");
    expect(inrPack.markdown).toContain("Brand Identity & Logo Files");
    expect(inrPack.markdown).toContain("Domain & DNS Registrar Details");
    expect(inrPack.markdown).toContain("Visual & Reference Benchmarks");
    expect(inrPack.markdown).toContain("Core Offer & Copy Inputs");
    expect(inrPack.markdown).toContain("60 minutes");
    expect(inrPack.html).toContain("DRAFT — REQUIRES FOUNDER APPROVAL BEFORE SENDING");
    expect(inrPack.html).toContain("#efebe3");
    expect(inrPack.html).toContain("#14130f");
    expect(inrPack.html).toContain("#b3321a");

    const usdPack = buildOnboardingDocuments({
      clientName: "Maya Lin",
      businessName: "Northline Coffee Co",
      serviceTier: "Launchpad",
      totalAmount: "$1,200",
      advancePercent: 40,
      dateStr: "2026-12-20",
    });

    expect(usdPack.currency).toBe("USD");
    expect(usdPack.formattedTotal).toBe("$1,200");
    expect(usdPack.formattedAdvance).toBe("$480");
    expect(usdPack.formattedBalance).toBe("$720");
    expect(usdPack.markdown).toContain("40%");
    expect(usdPack.markdown).toContain("60%");
  });

  it("formats all 4 required sections in buildEveningDigest including tomorrow's content and pending founder decisions", () => {
    const digest = buildEveningDigest({
      dateStr: "2026-12-20",
      calendarRows: [
        {
          Day: "5",
          Date: "2026-12-20",
          Channel: "INSTAGRAM",
          Format: "REEL",
          Title: "Day 5 Launch Reel",
          Hook: "Same-day custom website.",
          Asset_Path: "reels/reel-05.mp4",
          Status: "DRAFT",
          Approved_By_Human: "FALSE",
        },
        {
          Day: "6",
          Date: "2026-12-21",
          Channel: "LINKEDIN",
          Format: "CAROUSEL",
          Title: "Day 6 Conversion Teardown",
          Hook: "Why mobile buttons get ignored.",
          Asset_Path: "carousels/day-06.pdf",
          Status: "DRAFT",
          Approved_By_Human: "FALSE",
        },
      ],
      leads: [
        {
          business_name: "Studio Vana",
          lead_score: 82,
          pipeline_stage: "QUALIFIED",
          human_approved: false,
        },
      ],
      redditQueue: [
        {
          id: "t3_demo",
          subreddit: "smallbusiness",
          title: "Need feedback",
          skip: false,
          skip_reason: "",
          relevance_score: 80,
          pain_category: "CONVERSION_DROP",
          reply_draft: "Keep the hero clear.",
          human_approved: false,
        },
      ],
      auditLogEntries: [
        {
          dateStr: "2026-12-20",
          ready: false,
          reason: "Blocked: Approved_By_Human must be explicitly set to TRUE",
        },
      ],
    });

    expect(digest).toContain("## 1. Today's Execution Summary");
    expect(digest).toContain("## 2. Pipeline & Approval Delta");
    expect(digest).toContain("## 3. Tomorrow's Scheduled Content (2026-12-21)");
    expect(digest).toContain("## 4. Pending Founder Decisions");
    expect(digest).toContain("Day 5 Launch Reel");
    expect(digest).toContain("Day 6 Conversion Teardown");
    expect(digest).toContain("Approve Tomorrow's Content (1)");
    expect(digest).toContain("Studio Vana");
    expect(digest).toContain("REDDIT-REVIEW-2026-12-20.md");
  });
});

describe("ops-core: subdomain, placeholder detection, contact-page merge, and 1-click outreach links", () => {
  it("flags free subdomains (grexa.site) as high-intent FREE_SUBDOMAIN recommending Landing pages", () => {
    expect(detectFreeSubdomain("https://car-detailing-studio.grexa.site/")).toEqual({
      isFreeSubdomain: true,
      freeSubdomainProvider: "grexa.site",
    });
    expect(detectFreeSubdomain("https://detailingwizards.in/").isFreeSubdomain).toBe(false);

    const signals = analyzeHtmlSignals(
      `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>Car Detailing Studio Mohali</title><meta name="description" content="Professional car detailing and ceramic coating services across Mohali and Chandigarh."></head><body><a href="https://wa.me/919800000000">WhatsApp</a></body></html>`,
      { status: 200, finalUrl: "https://car-detailing-studio.grexa.site/" },
    );
    expect(signals.isFreeSubdomain).toBe(true);
    const scored = scoreLead(signals, {
      business_name: "Car Detailing Studio Mohali",
      website_url: "https://car-detailing-studio.grexa.site/",
      industry: "Car Detailing",
      location: "Chandigarh",
    });
    expect(scored.identified_problem).toContain("FREE_SUBDOMAIN");
    expect(scored.recommended_service).toBe("Landing pages");
    expect(scored.lead_score).toBeGreaterThanOrEqual(45);
    expect(scored.outreach_draft).toContain("free temporary subdomain");
  });

  it("detects leaked template placeholder names while ignoring script blocks", () => {
    const html = `<html><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>Luxury Salon & Academy</title><meta name="description" content="Hair styling and bridal makeup salon serving Patiala and Punjab."></head>
      <body>
        <script>const dummy = "john doe";</script>
        <div class="testimonial"><p>Lorem ipsum dolor sit amet</p><span>Lily Taylor</span><span>Olivia Smith</span></div>
        <a href="tel:+919800000000">Call</a>
      </body></html>`;
    const signals = analyzeHtmlSignals(html, {
      status: 200,
      finalUrl: "https://salon-demo.example/",
    });
    expect(signals.hasPlaceholderContent).toBe(true);
    expect(signals.placeholderMatches).toEqual(
      expect.arrayContaining(["Lorem ipsum", "Lily Taylor", "Olivia Smith"]),
    );
    expect(signals.placeholderMatches.join(" ").toLowerCase()).not.toContain("john doe");

    const scored = scoreLead(signals, {
      business_name: "Demo Salon",
      website_url: "https://salon-demo.example/",
      industry: "Salon",
    });
    expect(scored.identified_problem).toContain("PLACEHOLDER_CONTENT");
    expect(scored.identified_problem).toContain("Lily Taylor");
    expect(scored.outreach_draft).toContain("Lily Taylor");
  });

  it("merges secondary /contact or /track page CTAs so multi-page sites are not falsely flagged", () => {
    const home = analyzeHtmlSignals(
      `<html><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>Detailing Wizards Mohali</title><meta name="description" content="Premium ceramic coating and PPF studio in Mohali and Tricity region."></head><body><h1>Detailing Wizards</h1></body></html>`,
      { status: 200, finalUrl: "https://detailingwizards.in/" },
    );
    const contact = analyzeHtmlSignals(
      `<html><body><form><input name="phone"><button type="submit">Track your booking</button></form><a href="https://wa.me/919800000000">WhatsApp</a></body></html>`,
      { status: 200, finalUrl: "https://detailingwizards.in/track" },
    );
    const merged = mergeContactPageSignals(home, contact);
    expect(merged.hasFormElement).toBe(true);
    expect(merged.hasBookingOrEnquiryCta).toBe(true);
    expect(merged.hasWhatsappCta).toBe(true);

    const scored = scoreLead(merged, {
      business_name: "Detailing Wizards",
      website_url: "https://detailingwizards.in/",
      industry: "Car Detailing",
    });
    expect(scored.identified_problem).not.toContain("No verified direct enquiry form");
    expect(scored.outreach_draft).not.toContain("no verified direct enquiry form");
  });

  it("builds valid Indian wa.me / mailto links and 1-click media dashboard controls", () => {
    expect(extractIndianPhoneDigits("8264442840")).toBe("918264442840");
    expect(extractIndianPhoneDigits("099140 48420")).toBe("919914048420");
    expect(extractIndianPhoneDigits("9814277988 | info@thedetailingmafia.com")).toBe("919814277988");
    expect(extractEmailAddress("9814277988 | info@thedetailingmafia.com")).toBe("info@thedetailingmafia.com");

    const links = buildOutreachLinks({
      business_name: "The Detailing Mafia Patiala",
      website_url: "https://www.thedetailingmafia.com/locate-our-outlets/Patiala",
      public_contact: "9814277988 | info@thedetailingmafia.com",
      outreach_draft: "Hi team — quick mobile note.",
    });
    expect(links.whatsappUrl).toContain("https://wa.me/919814277988?text=");
    expect(links.mailtoUrl).toContain("mailto:info@thedetailingmafia.com?");

    const dashboard = buildOpsDashboardHtml({
      dateStr: "2026-12-21",
      leads: [
        {
          business_name: "The Detailing Mafia Patiala",
          website_url: "https://www.thedetailingmafia.com/locate-our-outlets/Patiala",
          public_contact: "9814277988 | info@thedetailingmafia.com",
          lead_score: 72,
          pipeline_stage: "QUALIFIED",
          identified_problem: "Missing meta description",
          outreach_draft: "Hi team — quick note.",
          human_approved: false,
        },
      ],
      mediaStatus: {
        carouselSlides: [
          "../carousels/carousel-01-60min-preview/slide-01.png",
          "../carousels/carousel-01-60min-preview/slide-02.png",
        ],
        carouselCaption: "Test IG caption",
        reelMp4Available: false,
        reelFrames: ["../reels/reel-01-60min-preview/scene-01.png"],
        reelCaption: "Test Reel caption",
      },
      redditQueue: [
        {
          id: "r1",
          subreddit: "smallbusiness",
          title: "Need site critique",
          skip: false,
          skip_reason: "",
          relevance_score: 85,
          pain_category: "CONVERSION_DROP",
          reply_draft: "Focus above the fold.",
          human_approved: false,
        },
      ],
    });
    expect(dashboard).toContain("https://wa.me/919814277988?text=");
    expect(dashboard).toContain("mailto:info@thedetailingmafia.com?");
    expect(dashboard).toContain("Copy Message");
    expect(dashboard).toContain("VERIFY ON PHONE");
    expect(dashboard).toContain("Copy Instagram Caption");
    expect(dashboard).toContain("Copy Reply");
    expect(dashboard).toContain("../carousels/carousel-01-60min-preview/slide-01.png");
    expect(dashboard).not.toMatch(/SUPABASE_SERVICE_ROLE_KEY|META_PAGE_ACCESS_TOKEN|YOUTUBE_CLIENT_SECRET/);
  });
});

describe("ops-core: ffmpeg resolution, client preview builder, and dashboard preview links", () => {
  it("resolves explicit FFMPEG_PATH overrides and returns empty string when absent", () => {
    expect(
      resolveFfmpegPath({
        env: { FFMPEG_PATH: "D:\\Development\\Webora\\repo\\package.json" },
        skipSystemSearch: true,
      }),
    ).toBe("D:\\Development\\Webora\\repo\\package.json");

    expect(
      resolveFfmpegPath({
        env: { FFMPEG_PATH: "Z:\\definitely-missing\\ffmpeg.exe" },
        skipSystemSearch: true,
      }),
    ).toBe("");
  });

  it("generates safe, banner-marked bespoke previews with zero leaked template placeholder names", () => {
    const html = buildClientPreviewHtml({
      ...PREVIEW_SPECS[0],
      brandName: 'The Hair Lounge <Test>',
    });
    expect(html).toContain("CONCEPT PREVIEW BY WEBORA");
    expect(html).toContain("webora.design");
    expect(html).toContain("The Hair Lounge &lt;Test&gt;");
    expect(html).not.toContain("The Hair Lounge <Test>");
    expect(html).not.toMatch(/lily taylor|olivia smith|lorem ipsum/i);
    expect(html).toContain("SCF 57, Phase 3B2");
    expect(html).toContain("SCO 20, Sector 27");
    expect(html).toContain("DSS 238, Sector 25");
  });

  it("renders Open Preview and Copy Preview PNG controls inside buildOpsDashboardHtml when previewMap matches a lead", () => {
    const dashboard = buildOpsDashboardHtml({
      dateStr: "2026-12-21",
      leads: [
        {
          business_name: "The Hair Lounge - Luxury Salon & Academy",
          website_url: "https://thehairloungesalon.com/",
          public_contact: "8264442840",
          lead_score: 80,
          pipeline_stage: "QUALIFIED",
          identified_problem: "Unreachable during check",
          outreach_draft: "Hi team — preview ready.",
          human_approved: false,
        },
      ],
      previewMap: {
        "the-hair-lounge": {
          htmlRelPath: "../previews/the-hair-lounge/index.html",
          desktopPngPath:
            "D:\\Development\\Webora\\marketing\\previews\\the-hair-lounge\\preview-desktop.png",
        },
      },
    });
    expect(dashboard).toContain("Open Preview &nearr;");
    expect(dashboard).toContain("../previews/the-hair-lounge/index.html");
    expect(dashboard).toContain("Copy Preview PNG");
    expect(dashboard).toContain("preview-desktop.png");
  });
});

describe("ops-core: HTTP fallback auditor, exact metric drafts, and dual phone|email buttons", () => {
  it("retries failed Playwright navigation with HTTP GET before marking unreachable", async () => {
    const result = await auditWithFallback("https://thehairloungesalon.example/", {
      playwrightAudit: async () => {
        throw new Error("Navigation timeout 12000ms");
      },
      httpFetch: async () => ({
        html: `<html><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>The Hair Lounge</title><meta name="description" content="Luxury salon and academy across Mohali, Chandigarh, and Panchkula."></head><body><a href="https://wa.me/918264442840">Book</a></body></html>`,
        meta: {
          status: 200,
          finalUrl: "https://thehairloungesalon.example/",
          latencyMs: 620,
          byteLength: 4200,
        },
      }),
    });
    expect(result.audit_mode).toBe("http_fallback");
    expect(result.signals.reachable).toBe(true);
    expect(result.signals.hasWhatsappCta).toBe(true);

    const bothFail = await auditWithFallback("https://down.example/", {
      playwrightAudit: async () => {
        throw new Error("timeout");
      },
      httpFetch: async () => ({
        html: "",
        meta: { status: 0, fetchError: "ECONNREFUSED" },
      }),
    });
    expect(bothFail.audit_mode).toBe("unreachable");
    expect(bothFail.signals.reachable).toBe(false);
  });

  it("quotes exact measured speed (13.2s) and HTML payload (949 KB) inside scoreLead outreach_draft", () => {
    const slowSignals = analyzeHtmlSignals(
      `<html><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>Detailing Studio Mohali</title><meta name="description" content="Professional detailing studio in Mohali and Chandigarh serving daily drivers."></head><body><a href="https://wa.me/919670075752">WhatsApp</a></body></html>`,
      {
        status: 200,
        finalUrl: "https://car-detailing-studio.grexa.site/",
        latencyMs: 13170,
        byteLength: 48000,
      },
    );
    const slowScored = scoreLead(slowSignals, {
      business_name: "CAR DETAILING STUDIO MOHALI",
      website_url: "https://car-detailing-studio.grexa.site/",
      industry: "Car Detailing",
      location: "Chandigarh",
    });
    expect(slowScored.outreach_draft).toContain("car-detailing-studio.grexa.site");
    expect(slowScored.outreach_draft).toContain("13.2s");

    const heavySignals = analyzeHtmlSignals(
      `<html><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>Detailify Studio</title><meta name="description" content="Ceramic coating and PPF studio in Chandigarh with direct bookings."></head><body><a href="https://wa.me/918146828920">Book</a></body></html>`,
      {
        status: 200,
        finalUrl: "https://detailify.in/",
        latencyMs: 1200,
        byteLength: 949 * 1024,
      },
    );
    const heavyScored = scoreLead(heavySignals, {
      business_name: "Detailify",
      website_url: "https://detailify.in/",
      industry: "Car Detailing",
      location: "Chandigarh",
    });
    expect(heavyScored.outreach_draft).toContain("949 KB");

    const franchiseScored = scoreLead(
      analyzeHtmlSignals("", { status: 0, fetchError: "blocked" }),
      {
        business_name: "The Detailing Mafia Patiala",
        website_url: "https://www.thedetailingmafia.com/locate-our-outlets/Patiala",
        industry: "Car Detailing",
        location: "Patiala",
      },
    );
    expect(franchiseScored.outreach_draft).toContain("corporate franchise directory");
    expect(franchiseScored.outreach_draft).not.toContain("unreachable");
  });

  it("renders both Open WhatsApp and Open Email buttons for dual phone | email contacts", () => {
    const html = buildOpsDashboardHtml({
      dateStr: "2026-12-21",
      leads: [
        {
          business_name: "The Hair Lounge - Luxury Salon & Academy",
          website_url: "https://thehairloungesalon.com/",
          public_contact: "8264442840 | thehairlounge2025@gmail.com",
          lead_score: 52,
          pipeline_stage: "QUALIFIED",
          identified_problem: "Missing meta description",
          outreach_draft: "Hi team — quick note.",
          human_approved: false,
        },
      ],
    });
    expect(html).toContain("https://wa.me/918264442840?text=");
    expect(html).toContain("mailto:thehairlounge2025@gmail.com?");
    expect(html).toContain("Open WhatsApp &nearr;");
    expect(html).toContain("Open Email &nearr;");
  });
});

describe("ops-core: social publisher request builders and safety helpers", () => {
  it("builds Meta IG Audio API URLs for trending and keyword searches", () => {
    const trending = buildIgAudioQueryUrl({
      version: "v26.0",
      igUserId: "17841400000",
      accessToken: "placeholder-val",
    });
    expect(trending).toContain("https://graph.facebook.com/v26.0/ig_audio?");
    expect(trending).toContain("user_id=17841400000");
    expect(trending).toContain("type=TRENDING");

    const searched = buildIgAudioQueryUrl({
      version: "v26.0",
      igUserId: "17841400000",
      accessToken: "placeholder-val",
      query: "minimal lo-fi",
    });
    expect(searched).toContain("q=minimal+lo-fi");
  });

  it("builds resumable IG Reel container payloads for standard, audio_id, and Trial Reel modes", () => {
    const standard = buildIgReelContainerPayload({ caption: "Launch Reel" });
    expect(standard).toEqual({
      media_type: "REELS",
      upload_type: "resumable",
      caption: "Launch Reel",
      share_to_feed: true,
    });

    const withAudioAndTrial = buildIgReelContainerPayload({
      caption: "Trial Test",
      shareToFeed: false,
      audioId: "99887766",
      isTrial: true,
      graduationStrategy: "MANUAL",
    });
    expect(withAudioAndTrial.audio_id).toBe("99887766");
    expect(withAudioAndTrial.share_to_feed).toBe(false);
    expect(withAudioAndTrial.trial_params).toEqual({
      graduation_strategy: "MANUAL",
    });
  });

  it("builds safe YouTube Shorts metadata auto-appending #Shorts and enforcing private when publishAt is set", () => {
    const draft = buildYoutubeShortMetadata({
      title: "60-Minute Website Preview",
      description: "Live preview before you commit.",
      privacyStatus: "private",
    });
    expect(draft.snippet.title).toContain("#Shorts");
    expect(draft.snippet.description).toContain("#Shorts");
    expect(draft.status.privacyStatus).toBe("private");

    const scheduled = buildYoutubeShortMetadata({
      title: "Already #Shorts Tagged",
      description: "Check webora.design",
      privacyStatus: "public",
      publishAt: "2026-12-22T12:30:00Z",
    });
    expect(scheduled.snippet.title).toBe("Already #Shorts Tagged");
    expect(scheduled.status.privacyStatus).toBe("private");
    expect(scheduled.status.publishAt).toBe("2026-12-22T12:30:00Z");
  });

  it("reports boolean credential presence without echoing secret values and validates carousel JPEG paths", () => {
    const hints = formatMetaTokenHint({
      META_GRAPH_VERSION: "v26.0",
      META_IG_USER_ID: "12345",
      META_PAGE_ID: "67890",
      META_PAGE_ACCESS_TOKEN: "demo-value-never-printed",
    });
    expect(hints).toEqual({
      graphVersion: "v26.0",
      hasIgUserId: true,
      hasMetaPageId: true,
      hasMetaToken: true,
      hasSupabaseStorage: false,
      hasYoutubeOauth: false,
    });
    expect(JSON.stringify(hints)).not.toContain("demo-value-never-printed");

    expect(
      resolveJpegCarouselOutputPath("D:/marketing/carousels/slide-01.png"),
    ).toBe("D:/marketing/carousels/slide-01.jpg");
    expect(() => resolveJpegCarouselOutputPath("D:/marketing/notes.txt")).toThrow();
  });

  it("parses intro CLI flags and gracefully skips when webora-intro.mp4 is missing", () => {
    expect(
      resolveIntroOptions(["--no-intro"], {
        fileExists: () => true,
      }),
    ).toEqual({
      enabled: false,
      introPath: "",
      position: "start",
      missingReason: "disabled_by_flag",
    });

    const missing = resolveIntroOptions([], {
      defaultIntroPath: DEFAULT_INTRO_PATH,
      fileExists: () => false,
    });
    expect(missing.enabled).toBe(false);
    expect(missing.missingReason).toContain("intro_not_found:");

    const custom = resolveIntroOptions(
      ["--intro", "D:\\custom\\intro.mp4", "--intro-position", "end"],
      { fileExists: () => true },
    );
    expect(custom.enabled).toBe(true);
    expect(custom.position).toBe("end");
    expect(custom.introPath).toContain("intro.mp4");

    expect(() =>
      resolveIntroOptions(["--intro-position", "middle"], {
        fileExists: () => true,
      }),
    ).toThrow(/Invalid --intro-position/);
  });
});
