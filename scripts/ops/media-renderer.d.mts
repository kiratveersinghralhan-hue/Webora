export function resolveFfmpegPath(options?: {
  env?: Record<string, string | undefined>;
  extraDirs?: string[];
  skipSystemSearch?: boolean;
}): string;
