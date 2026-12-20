export const DEFAULT_INTRO_PATH: string;

export function resolveFfmpegPath(options?: {
  env?: Record<string, string | undefined>;
  extraDirs?: string[];
  skipSystemSearch?: boolean;
}): string;

export function resolveIntroOptions(
  argv?: string[],
  options?: {
    defaultIntroPath?: string;
    fileExists?: (filePath: string) => boolean;
  },
): {
  enabled: boolean;
  introPath: string;
  position: "start" | "end";
  missingReason: string;
};
