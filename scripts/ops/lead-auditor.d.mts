import type { HtmlSignals } from "./ops-core.mjs";

export function auditWithFallback(
  rawUrl: string,
  options?: {
    playwrightAudit?: ((url: string) => Promise<HtmlSignals>) | null;
    httpFetch?: (url: string) => Promise<{
      html: string;
      meta: Record<string, unknown>;
    }>;
  },
): Promise<{
  signals: HtmlSignals;
  audit_mode: "playwright" | "http_fallback" | "unreachable";
}>;
