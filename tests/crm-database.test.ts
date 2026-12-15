import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const db = new PGlite();

beforeAll(async () => {
  await db.exec(
    "create role anon; create role authenticated; create role service_role bypassrls; grant usage on schema public to anon, authenticated, service_role;",
  );
  await db.exec(
    await readFile(
      "supabase/migrations/20261005162001_webora_enquiries.sql",
      "utf8",
    ),
  );
  await db.exec(
    await readFile(
      "supabase/migrations/20261215193000_webora_crm_and_ops.sql",
      "utf8",
    ),
  );
});

afterAll(() => db.close());

describe("CRM, content queue and autonomous ops schema", () => {
  it("enables RLS on webora_leads, webora_content_queue and webora_ops_logs", async () => {
    const result = await db.query<{ relname: string; relrowsecurity: boolean }>(
      "select relname, relrowsecurity from pg_class where relname in ('webora_leads','webora_content_queue','webora_ops_logs') order by relname",
    );
    expect(result.rows).toEqual([
      { relname: "webora_content_queue", relrowsecurity: true },
      { relname: "webora_leads", relrowsecurity: true },
      { relname: "webora_ops_logs", relrowsecurity: true },
    ]);
  });

  it("denies anon and authenticated roles all direct access to CRM and ops tables", async () => {
    for (const role of ["anon", "authenticated"]) {
      await db.exec(`set role ${role}`);
      for (const table of [
        "webora_leads",
        "webora_content_queue",
        "webora_ops_logs",
      ]) {
        await expect(db.query(`select * from ${table}`)).rejects.toThrow(
          /permission denied/,
        );
        await expect(db.query(`delete from ${table}`)).rejects.toThrow(
          /permission denied/,
        );
      }
      await db.exec("reset role");
    }
  });

  it("defaults human_approved to false and enforces approval gates on leads and content", async () => {
    await db.exec("set role service_role");
    try {
      const lead = await db.query<{
        id: string;
        human_approved: boolean;
        pipeline_stage: string;
        updated_at: string;
      }>(
        `insert into public.webora_leads (
          business_name, website_url, industry, location, identified_problem,
          recommended_service, lead_score, source, outreach_draft
        ) values (
          'Apex Detailing Studio', 'https://example.com', 'Automotive', 'Chandigarh, IN',
          'No mobile booking CTA above fold', 'Business websites', 82, 'WEBSITE_AUDIT',
          'Hi team, noticed a quick mobile conversion opportunity...'
        ) returning id, human_approved, pipeline_stage, updated_at::text`,
      );
      expect(lead.rows[0].human_approved).toBe(false);
      expect(lead.rows[0].pipeline_stage).toBe("DISCOVERED");

      // Outbound lead cannot move to CONTACTED while human_approved is false
      await expect(
        db.query(
          "update public.webora_leads set pipeline_stage = 'CONTACTED' where id = $1",
          [lead.rows[0].id],
        ),
      ).rejects.toThrow(/webora_leads_outbound_approval_gate/);

      // Once human_approved = true, transition to CONTACTED succeeds
      const approvedLead = await db.query<{ pipeline_stage: string }>(
        "update public.webora_leads set human_approved = true, pipeline_stage = 'CONTACTED' where id = $1 returning pipeline_stage",
        [lead.rows[0].id],
      );
      expect(approvedLead.rows[0].pipeline_stage).toBe("CONTACTED");

      // Content queue defaults human_approved to false and blocks unapproved publishing
      const post = await db.query<{
        id: string;
        human_approved: boolean;
        status: string;
      }>(
        `insert into public.webora_content_queue (
          platform, format, title, caption, hashtags, asset_path
        ) values (
          'INSTAGRAM', 'REEL', 'First Preview in 60 Minutes',
          'Custom preview in under 60 minutes.', '#webora #webdesign',
          'D:/Development/Webora/marketing/reels/reel-01.mp4'
        ) returning id, human_approved, status`,
      );
      expect(post.rows[0].human_approved).toBe(false);
      expect(post.rows[0].status).toBe("DRAFT");

      for (const blockedStatus of ["APPROVED", "SCHEDULED", "PUBLISHED"]) {
        await expect(
          db.query(
            "update public.webora_content_queue set status = $1 where id = $2",
            [blockedStatus, post.rows[0].id],
          ),
        ).rejects.toThrow(/webora_content_publish_approval_gate/);
      }

      const scheduled = await db.query<{ status: string }>(
        "update public.webora_content_queue set human_approved = true, status = 'SCHEDULED' where id = $1 returning status",
        [post.rows[0].id],
      );
      expect(scheduled.rows[0].status).toBe("SCHEDULED");

      // Ops log records structured workflow execution
      const log = await db.query<{ status: string }>(
        `insert into public.webora_ops_logs (
          workflow_name, action, entity_type, entity_id, status, details
        ) values (
          'lead-discovery', 'audit_scored', 'webora_leads', $1, 'SUCCESS',
          '{"score": 82}'::jsonb
        ) returning status`,
        [lead.rows[0].id],
      );
      expect(log.rows[0].status).toBe("SUCCESS");
    } finally {
      await db.exec("reset role");
    }
  });
});
