export interface PreviewSpec {
  slug: string;
  theme: string;
  brandName: string;
  subtitle: string;
  tagline: string;
  eyebrow: string;
  ctaLabel: string;
  ctaHref: string;
  ctaNote: string;
  secondaryLabel: string;
  secondaryHref: string;
  servicesTitle: string;
  services: { num: string; title: string; desc: string }[];
  locationsTitle: string;
  locationsIntro: string;
  locations: { city: string; address: string; badge: string }[];
  featureBand: {
    id: string;
    eyebrow: string;
    title: string;
    desc: string;
    ctaLabel: string;
    ctaHref: string;
  };
  stickyMobileCta?: { label: string; href: string };
}

export const PREVIEW_SPECS: PreviewSpec[];

export function buildClientPreviewHtml(
  spec: PreviewSpec,
  fonts?: { spaceGrotesk?: string; dmSans?: string },
): string;
