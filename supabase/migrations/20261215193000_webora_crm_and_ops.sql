-- Additive Phase 2 foundation: central outbound/inbound CRM leads, multi-channel
-- content queue, and autonomous workflow audit logs.
-- Security boundary: service_role only; zero anon/authenticated direct access;
-- human_approved defaults to false and is enforced at the constraint level
-- before outbound lead contact or social content scheduling/publishing.

create function public.webora_set_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.updated_at := pg_catalog.now();
  return new;
end;
$$;

revoke all on function public.webora_set_updated_at() from public, anon, authenticated;
grant execute on function public.webora_set_updated_at() to service_role;

create table public.webora_leads (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  business_name text not null check (length(btrim(business_name)) between 1 and 200),
  website_url text not null default '' check (
    length(website_url) <= 500
    and (website_url = '' or website_url ~ '^https?://[^[:space:]]+$')
  ),
  industry text not null default '' check (length(industry) <= 120),
  location text not null default '' check (length(location) <= 200),
  public_contact text not null default '' check (length(public_contact) <= 254),
  social_profile text not null default '' check (length(social_profile) <= 500),
  identified_problem text not null default '' check (length(identified_problem) <= 2000),
  recommended_service text not null default '' check (length(recommended_service) <= 200),
  lead_score integer not null default 0 check (lead_score between 0 and 100),
  pipeline_stage text not null default 'DISCOVERED' check (
    pipeline_stage in (
      'DISCOVERED',
      'QUALIFIED',
      'CONTACTED',
      'INTERESTED',
      'MEETING_BOOKED',
      'PROPOSAL_SENT',
      'WON',
      'LOST'
    )
  ),
  next_followup_at timestamptz,
  source text not null default 'WEBSITE_AUDIT' check (
    source in (
      'WEBSITE_AUDIT',
      'INSTAGRAM',
      'REDDIT',
      'REFERRAL',
      'INBOUND_FORM'
    )
  ),
  outreach_draft text not null default '' check (length(outreach_draft) <= 8000),
  human_approved boolean not null default false,
  notes text not null default '' check (length(notes) <= 8000),
  constraint webora_leads_outbound_approval_gate check (
    pipeline_stage <> 'CONTACTED'
    or human_approved = true
    or source = 'INBOUND_FORM'
  )
);

create trigger webora_leads_set_updated_at
before update on public.webora_leads
for each row
execute function public.webora_set_updated_at();

create index webora_leads_stage_score_idx
  on public.webora_leads (pipeline_stage, lead_score desc, created_at desc);

create index webora_leads_followup_pending_idx
  on public.webora_leads (next_followup_at)
  where next_followup_at is not null and pipeline_stage not in ('WON', 'LOST');

create table public.webora_content_queue (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  scheduled_for timestamptz,
  platform text not null check (
    platform in (
      'INSTAGRAM',
      'YOUTUBE_SHORTS',
      'LINKEDIN',
      'REDDIT',
      'X',
      'THREADS',
      'FACEBOOK'
    )
  ),
  format text not null default 'POST' check (length(btrim(format)) between 1 and 80),
  title text not null check (length(btrim(title)) between 1 and 300),
  caption text not null default '' check (length(caption) <= 8000),
  hashtags text not null default '' check (length(hashtags) <= 2000),
  asset_path text not null default '' check (length(asset_path) <= 1000),
  status text not null default 'DRAFT' check (
    status in (
      'DRAFT',
      'READY_FOR_REVIEW',
      'APPROVED',
      'SCHEDULED',
      'PUBLISHED',
      'FAILED'
    )
  ),
  human_approved boolean not null default false,
  external_post_id text not null default '' check (length(external_post_id) <= 255),
  constraint webora_content_publish_approval_gate check (
    status not in ('APPROVED', 'SCHEDULED', 'PUBLISHED')
    or human_approved = true
  )
);

create index webora_content_queue_status_created_idx
  on public.webora_content_queue (status, created_at desc);

create index webora_content_queue_schedule_idx
  on public.webora_content_queue (scheduled_for, platform)
  where status in ('APPROVED', 'SCHEDULED') and human_approved = true;

create table public.webora_ops_logs (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  workflow_name text not null check (length(btrim(workflow_name)) between 1 and 150),
  action text not null check (length(btrim(action)) between 1 and 150),
  entity_type text not null default '' check (length(entity_type) <= 100),
  entity_id uuid,
  status text not null check (status in ('SUCCESS', 'SKIPPED', 'ERROR')),
  details jsonb not null default '{}'::jsonb check (
    jsonb_typeof(details) = 'object'
    and octet_length(details::text) <= 16000
  )
);

create index webora_ops_logs_workflow_created_idx
  on public.webora_ops_logs (workflow_name, created_at desc);

create index webora_ops_logs_entity_idx
  on public.webora_ops_logs (entity_type, entity_id, created_at desc)
  where entity_id is not null;

alter table public.webora_leads enable row level security;
alter table public.webora_content_queue enable row level security;
alter table public.webora_ops_logs enable row level security;

revoke all on public.webora_leads, public.webora_content_queue, public.webora_ops_logs
  from public, anon, authenticated;

grant select, insert, update, delete
  on public.webora_leads, public.webora_content_queue, public.webora_ops_logs
  to service_role;

create policy webora_leads_service_role_all
  on public.webora_leads
  for all
  to service_role
  using (true)
  with check (true);

create policy webora_content_queue_service_role_all
  on public.webora_content_queue
  for all
  to service_role
  using (true)
  with check (true);

create policy webora_ops_logs_service_role_all
  on public.webora_ops_logs
  for all
  to service_role
  using (true)
  with check (true);
