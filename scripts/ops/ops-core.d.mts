export interface HtmlSignals {
  reachable: boolean;
  status: number;
  fetchError: string;
  finalUrl: string;
  isHttps: boolean;
  isFreeSubdomain: boolean;
  freeSubdomainProvider: string;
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
  hasPlaceholderContent: boolean;
  placeholderMatches: string[];
  contactPageChecked?: boolean;
  contactPageUrl?: string;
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
  audit_mode?: string;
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

export interface RedditPostInput {
  id?: string;
  subreddit?: string;
  title?: string;
  selftext?: string;
  author?: string;
  url?: string;
  permalink?: string;
  locked?: boolean;
  over_18?: boolean;
  removed_by_category?: string | null;
  created_utc?: number;
}

export interface RedditScoreResult {
  skip: boolean;
  skip_reason: string;
  relevance_score: number;
  pain_category: string;
  reply_draft: string;
  human_approved: boolean;
}

export interface RedditQueueItem extends RedditPostInput, RedditScoreResult {
  discovered_at?: string;
}

export interface PublishReadinessResult {
  ready: boolean;
  reason: string;
}

export interface ProposalInput {
  clientName?: string;
  businessName?: string;
  websiteUrl?: string;
  serviceTier?: string;
  identifiedProblem?: string;
  timeline?: string;
  priceRange?: string;
  dateStr?: string;
}

export interface ProposalDocumentsResult {
  slug: string;
  tierLabel: string;
  resolvedPriceRange: string;
  resolvedTimeline: string;
  markdown: string;
  html: string;
}

export function escapeHtml(value: unknown): string;
export function slugify(value: unknown): string;
export function scoreRedditPost(post?: RedditPostInput): RedditScoreResult;
export function evaluatePublishReadiness(
  calendarRow: Partial<CalendarRow> | null | undefined,
  envState?: {
    assetExists?: boolean;
    hasMetaCreds?: boolean;
    hasYoutubeCreds?: boolean;
  },
): PublishReadinessResult;
export function buildProposalDocuments(
  params?: ProposalInput,
): ProposalDocumentsResult;
export function detectFreeSubdomain(rawUrl: string | null | undefined): {
  isFreeSubdomain: boolean;
  freeSubdomainProvider: string;
};
export function mergeContactPageSignals(
  homeSignals: HtmlSignals,
  contactSignals: HtmlSignals | null | undefined,
): HtmlSignals;
export function extractIndianPhoneDigits(contactStr?: string | null): string;
export function extractEmailAddress(contactStr?: string | null): string;
export function buildOutreachLinks(lead: Partial<CrmLead>): {
  whatsappUrl: string;
  mailtoUrl: string;
  markSentCmd: string;
};
export interface DashboardMediaStatus {
  carouselSlides?: string[];
  carouselCaption?: string;
  reelMp4Available?: boolean;
  reelFrames?: string[];
  reelCaption?: string;
}
export interface PreviewMapEntry {
  htmlRelPath: string;
  desktopPngPath: string;
  mobilePngPath?: string;
}
export function buildOpsDashboardHtml(params: {
  dateStr: string;
  calendarRows?: CalendarRow[];
  leads?: CrmLead[];
  redditQueue?: RedditQueueItem[];
  proposals?: string[];
  mediaStatus?: DashboardMediaStatus;
  previewMap?: Record<string, PreviewMapEntry>;
  syncStatus?: string;
}): string;

export interface OnboardingInput {
  clientName?: string;
  businessName?: string;
  serviceTier?: string;
  totalAmount?: number | string;
  advancePercent?: number;
  currency?: "INR" | "USD" | string;
  dateStr?: string;
}

export interface OnboardingDocumentsResult {
  slug: string;
  invoiceRef: string;
  tierLabel: string;
  currency: string;
  formattedTotal: string;
  formattedAdvance: string;
  formattedBalance: string;
  markdown: string;
  html: string;
}

export interface AuditLogEntry {
  timestamp?: string;
  dateStr?: string;
  mode?: string;
  day?: string;
  channel?: string;
  format?: string;
  title?: string;
  ready?: boolean;
  reason?: string;
  published?: boolean;
}

export function buildOnboardingDocuments(
  params?: OnboardingInput,
): OnboardingDocumentsResult;

export function buildEveningDigest(params: {
  dateStr: string;
  calendarRows?: CalendarRow[];
  leads?: CrmLead[];
  redditQueue?: RedditQueueItem[];
  auditLogEntries?: AuditLogEntry[];
}): string;

export function buildIgAudioQueryUrl(params?: {
  version?: string;
  igUserId?: string;
  accessToken?: string;
  query?: string;
  audioType?: string;
}): string;

export function buildIgReelContainerPayload(params?: {
  caption?: string;
  shareToFeed?: boolean;
  audioId?: string;
  isTrial?: boolean;
  graduationStrategy?: string;
}): {
  media_type: "REELS";
  upload_type: "resumable";
  caption: string;
  share_to_feed: boolean;
  audio_id?: string;
  trial_params?: { graduation_strategy: string };
};

export function buildYoutubeShortMetadata(params?: {
  title?: string;
  description?: string;
  tags?: string[];
  privacyStatus?: "private" | "unlisted" | "public" | string;
  publishAt?: string;
}): {
  snippet: {
    title: string;
    description: string;
    tags: string[];
    categoryId: string;
  };
  status: {
    privacyStatus: string;
    selfDeclaredMadeForKids: boolean;
    publishAt?: string;
  };
};

export function formatMetaTokenHint(
  env?: Record<string, string | undefined>,
): {
  graphVersion: string;
  hasIgUserId: boolean;
  hasMetaPageId: boolean;
  hasMetaToken: boolean;
  hasSupabaseStorage: boolean;
  hasYoutubeOauth: boolean;
};

export function resolveJpegCarouselOutputPath(inputPath: string): string;
