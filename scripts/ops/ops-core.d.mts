export interface HtmlSignals {
  reachable: boolean;
  status: number;
  fetchError: string;
  finalUrl: string;
  isHttps: boolean;
  title: string;
  hasTitle: boolean;
  metaDescription: string;
  hasMetaDescription: boolean;
  hasViewport: boolean;
  hasWhatsappCta: boolean;
  hasPhoneOrEmailCta: boolean;
  hasFormElement: boolean;
  hasBookingOrEnquiryCta: boolean;
  hasAnyConversionCta: boolean;
  byteLength: number;
  latencyMs: number;
  isBloated: boolean;
  isSlow: boolean;
}

export interface ResponseMeta {
  finalUrl?: string;
  status?: number;
  latencyMs?: number;
  byteLength?: number;
  fetchError?: string;
  isHttps?: boolean;
}

export interface ProspectInput {
  business_name?: string;
  website_url?: string;
  industry?: string;
  location?: string;
  public_contact?: string;
  social_profile?: string;
}

export interface LeadScoreResult {
  lead_score: number;
  identified_problem: string;
  recommended_service: string;
  outreach_draft: string;
}

export interface CrmLead extends ProspectInput, LeadScoreResult {
  id?: string;
  created_at?: string;
  updated_at?: string;
  normalized_domain?: string;
  pipeline_stage?: string;
  next_followup_at?: string | null;
  source?: string;
  human_approved?: boolean;
  notes?: string;
}

export interface CalendarRow {
  Day: string;
  Date: string;
  Channel: string;
  Format: string;
  Title: string;
  Hook: string;
  Asset_Path: string;
  Status: string;
  Approved_By_Human: string;
  Published_URL?: string;
  Notes?: string;
}

export function parseCsv(text: string): Record<string, string>[];
export function stringifyCsv(
  rows: Record<string, unknown>[],
  columns: string[],
): string;
export function loadLocalEnv(envPath?: string): Record<string, string | undefined>;
export function normalizeDomain(rawUrl: string | null | undefined): string;
export function analyzeHtmlSignals(
  html: string,
  responseMeta?: ResponseMeta,
): HtmlSignals;
export function scoreLead(
  signals: Partial<HtmlSignals>,
  prospect?: ProspectInput,
): LeadScoreResult;
export function deduplicateLeads(
  existingLeads: CrmLead[],
  incomingLeads: CrmLead[],
): CrmLead[];
export function buildDailyBrief(params: {
  dateStr: string;
  calendarRows?: CalendarRow[];
  leads?: CrmLead[];
  enquiries?: Record<string, unknown>[];
  syncStatus?: string;
}): string;
