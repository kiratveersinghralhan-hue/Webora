import { describe, expect, it } from "vitest";
import {
  parseCsv,
  stringifyCsv,
  normalizeDomain,
  analyzeHtmlSignals,
  scoreLead,
  deduplicateLeads,
  buildDailyBrief,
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
