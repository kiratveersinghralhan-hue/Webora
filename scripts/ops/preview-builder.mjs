import { readFile, writeFile, mkdir, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import { escapeHtml } from "./ops-core.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "../..");
const PUBLIC_DIR = path.join(REPO_ROOT, "public");
const MARKETING_ROOT = path.resolve(REPO_ROOT, "../marketing");
const PREVIEWS_DIR = path.join(MARKETING_ROOT, "previews");

async function toDataUri(filePath, mimeType) {
  const bytes = await readFile(filePath);
  return `data:${mimeType};base64,${bytes.toString("base64")}`;
}

export const PREVIEW_SPECS = [
  {
    slug: "the-hair-lounge",
    theme: "luxury-cream",
    brandName: "The Hair Lounge",
    subtitle: "Luxury Salon & Academy",
    tagline: "Hair, skin, bridal, and certified academy training across Mohali, Chandigarh, and Panchkula.",
    eyebrow: "TRICITY · SALON & ACADEMY",
    ctaLabel: "Book on WhatsApp",
    ctaHref: "https://wa.me/918264442840?text=Hi%20The%20Hair%20Lounge%20team%20%E2%80%94%20I%27d%20like%20to%20book%20an%20appointment%20or%20academy%20consultation.",
    ctaNote: "Direct WhatsApp booking: +91 8264442840",
    secondaryLabel: "Explore Academy Programs",
    secondaryHref: "#academy",
    servicesTitle: "Signature Services",
    services: [
      {
        num: "01",
        title: "Hair Styling",
        desc: "Precision cuts, global colour, keratin treatments, and bespoke hair transformations tailored for every texture.",
      },
      {
        num: "02",
        title: "Skin & Bridal",
        desc: "Pre-bridal rituals, HD & airbrush bridal styling, clinical facials, and occasion makeup preparation.",
      },
      {
        num: "03",
        title: "Grooming",
        desc: "Executive grooming, beard architecture, scalp care, and refresh packages for daily confidence.",
      },
      {
        num: "04",
        title: "Academy Programs",
        desc: "Structured hands-on hair, makeup, and salon mastery tracks for aspiring beauty professionals.",
      },
    ],
    locationsTitle: "Three Tricity Flagships",
    locationsIntro: "Choose your nearest branch below to request an appointment directly on WhatsApp.",
    locations: [
      {
        city: "Mohali",
        address: "SCF 57, Phase 3B2, Mohali",
        badge: "Flagship",
      },
      {
        city: "Chandigarh",
        address: "SCO 20, Sector 27, Chandigarh",
        badge: "Salon",
      },
      {
        city: "Panchkula",
        address: "DSS 238, Sector 25, Panchkula",
        badge: "Salon",
      },
    ],
    featureBand: {
      id: "academy",
      eyebrow: "THE HAIR LOUNGE ACADEMY",
      title: "Build a career in hair, skin & bridal artistry.",
      desc: "Practical studio mentoring covering modern cutting, colour theory, bridal styling, and real salon workflow. Message us to check upcoming batch schedules across Mohali, Chandigarh, and Panchkula.",
      ctaLabel: "Enquire About Batches",
      ctaHref: "https://wa.me/918264442840?text=Hi%20The%20Hair%20Lounge%20Academy%20%E2%80%94%20please%20share%20upcoming%20course%20details.",
    },
  },
  {
    slug: "car-detailing-studio-mohali",
    theme: "obsidian-auto",
    brandName: "CAR DETAILING STUDIO MOHALI",
    subtitle: "Automotive Protection & Detailing",
    tagline: "Dedicated custom-domain showroom concept built to replace temporary subdomains and convert mobile drivers fast.",
    eyebrow: "SECTOR 48-C MOTOR MARKET · CHANDIGARH",
    ctaLabel: "Request a Quote",
    ctaHref: "#book",
    ctaNote: "Concept demo CTA — connect verified WhatsApp number before launch",
    secondaryLabel: "Explore Services",
    secondaryHref: "#services",
    servicesTitle: "Protection & Detailing Menu",
    services: [
      {
        num: "01",
        title: "Paint Protection Film (PPF)",
        desc: "Self-healing optical film shielding bumpers, bonnets, and full exteriors from stone chips and swirl marks.",
      },
      {
        num: "02",
        title: "Ceramic Coating",
        desc: "Hydrophobic multi-layer surface protection engineered for deep gloss and effortless washing in Indian conditions.",
      },
      {
        num: "03",
        title: "Paint Correction",
        desc: "Multi-stage machine polishing to eliminate oxidation, holograms, and wash scratches safely.",
      },
      {
        num: "04",
        title: "Interior Detailing",
        desc: "Deep steam sanitization, leather conditioning, and trim restoration for a crisp factory-fresh cabin.",
      },
    ],
    locationsTitle: "Studio Location",
    locationsIntro: "Drop by for an in-person paint inspection and tailored package recommendation.",
    locations: [
      {
        city: "Chandigarh / Mohali",
        address: "Sector 48-C Motor Market, Chandigarh",
        badge: "Workshop",
      },
    ],
    featureBand: {
      id: "book",
      eyebrow: "OWN YOUR DOMAIN · CONVERT MOBILE TRAFFIC",
      title: "Book a paint inspection & quote.",
      desc: "On launch, this section connects straight to your confirmed WhatsApp Business number and Google Maps pin so Sector 48-C visitors reach you in one tap.",
      ctaLabel: "Demo Quote Trigger (Confirm Number)",
      ctaHref: "#book",
    },
    stickyMobileCta: {
      label: "Get Detailing Quote · Sector 48-C",
      href: "#book",
    },
  },
  {
    slug: "q3-detailers",
    theme: "motorsport-editorial",
    brandName: "Q3 Detailers",
    subtitle: "Multi-City Automotive Detailing Network",
    tagline: "Precision PPF, ceramic protection, and paint correction anchored by our Patiala flagship across Punjab & Haryana.",
    eyebrow: "PATIALA FLAGSHIP · NORTH INDIA NETWORK",
    ctaLabel: "Request Instant Estimate",
    ctaHref: "#estimate",
    ctaNote: "Concept demo CTA — confirm central WhatsApp routing before live launch",
    secondaryLabel: "Find Your Studio",
    secondaryHref: "#studios",
    servicesTitle: "Detailing Disciplines",
    services: [
      {
        num: "01",
        title: "PPF Installation",
        desc: "Edge-wrapped gloss and matte protection films tailored to daily commuters and enthusiast builds.",
      },
      {
        num: "02",
        title: "Ceramic & Graphene",
        desc: "Long-term gloss retention, UV resistance, and hydrophobic slickness suited for North Indian highways.",
      },
      {
        num: "03",
        title: "Paint Restoration",
        desc: "Controlled correction processes restoring clarity and depth across clear coats.",
      },
      {
        num: "04",
        title: "Cabin & Glass Care",
        desc: "Interior deep cleaning, leather protection, and hydrophobic windshield treatments.",
      },
    ],
    locationsTitle: "Multi-City Studio Locator",
    locationsIntro: "Select your city to inspect studio availability across Punjab & Haryana.",
    locations: [
      {
        city: "Patiala",
        address: "YPS Road Flagship, Patiala",
        badge: "Flagship",
      },
      { city: "Mohali", address: "Q3 Detailers — Mohali Studio", badge: "Studio" },
      { city: "Ludhiana", address: "Q3 Detailers — Ludhiana Studio", badge: "Studio" },
      { city: "Sangrur", address: "Q3 Detailers — Sangrur Studio", badge: "Studio" },
      { city: "Malerkotla", address: "Q3 Detailers — Malerkotla Studio", badge: "Studio" },
      { city: "Barnala", address: "Q3 Detailers — Barnala Studio", badge: "Studio" },
      { city: "Ambala", address: "Q3 Detailers — Ambala Studio", badge: "Studio" },
      { city: "Bathinda", address: "Q3 Detailers — Bathinda Studio", badge: "Studio" },
    ],
    featureBand: {
      id: "estimate",
      eyebrow: "INSTANT MOBILE ESTIMATE",
      title: "Select your city & vehicle segment.",
      desc: "Connecting all 8 Q3 Detailers studios behind one fast estimate flow ensures Patiala flagship and regional enquiries route cleanly on mobile.",
      ctaLabel: "Demo Estimate Flow (Confirm Number)",
      ctaHref: "#estimate",
    },
    stickyMobileCta: {
      label: "Find Studio & Request Estimate",
      href: "#studios",
    },
  },
  {
    slug: "amil-s-hair-lounge",
    theme: "charcoal-ivory-editorial",
    brandName: "Amil's Hair Lounge",
    subtitle: "Hair & Bridal Salon — Patiala",
    tagline: "Editorial hair artistry, bridal makeup, skin care, and grooming at SCO-24, Leela Bhawan, Patiala.",
    eyebrow: "SCO-24 · LEELA BHAWAN · PATIALA",
    ctaLabel: "Book on WhatsApp",
    ctaHref: "https://wa.me/919914048420?text=Hi%20Amil%27s%20Hair%20Lounge%20team%20%E2%80%94%20I%27d%20like%20to%20book%20a%20hair%20or%20bridal%20consultation%20at%20Leela%20Bhawan.",
    ctaNote: "Direct WhatsApp booking: +91 99140 48420",
    secondaryLabel: "View Services",
    secondaryHref: "#services",
    servicesTitle: "Hair, Bridal & Skin",
    services: [
      {
        num: "01",
        title: "Bridal Artistry",
        desc: "Bespoke bridal styling, pre-bridal skin preparation, and occasion makeup tailored to your timeline.",
      },
      {
        num: "02",
        title: "Hair Design & Colour",
        desc: "Precision haircuts, texture treatments, highlights, and colour refreshes crafted for effortless upkeep.",
      },
      {
        num: "03",
        title: "Skin & Facials",
        desc: "Hydrating facials, glow rituals, and restorative skin care designed for Patiala's climate.",
      },
      {
        num: "04",
        title: "Personal Grooming",
        desc: "Clean styling, hair spa therapies, and event-ready grooming sessions for men and women.",
      },
    ],
    locationsTitle: "Visit Us in Leela Bhawan",
    locationsIntro: "Book ahead on WhatsApp for priority bridal consultations and weekend appointments.",
    locations: [
      {
        city: "Patiala",
        address: "SCO-24, Leela Bhawan, Patiala",
        badge: "Salon",
      },
    ],
    featureBand: {
      id: "bridal",
      eyebrow: "BRIDAL & OCCASION ENQUIRIES",
      title: "Reserve your consultation at Leela Bhawan.",
      desc: "Skip slow pages and missed calls. Reach Amil's Hair Lounge directly on WhatsApp to check stylist availability and bridal dates.",
      ctaLabel: "Message on WhatsApp",
      ctaHref: "https://wa.me/919914048420?text=Hi%20Amil%27s%20Hair%20Lounge%20%E2%80%94%20please%20share%20bridal%20consultation%20slots.",
    },
    stickyMobileCta: {
      label: "Book on WhatsApp · +91 99140 48420",
      href: "https://wa.me/919914048420?text=Hi%20Amil%27s%20Hair%20Lounge%20team%20%E2%80%94%20I%27d%20like%20to%20book%20an%20appointment.",
    },
  },
  {
    slug: "teji-barber",
    theme: "monochrome-barber",
    brandName: "Teji Barber Unisex Salon & Academy",
    subtitle: "Unisex Salon & Grooming Academy — Patiala",
    tagline: "Sharp cuts, modern grooming, unisex salon services, and hands-on academy training in Sidhu Colony, Patiala.",
    eyebrow: "SIDHU COLONY · PATIALA · @TEJI_BARBER",
    ctaLabel: "Book on WhatsApp",
    ctaHref: "https://wa.me/918728991990?text=Hi%20Teji%20Barber%20team%20%E2%80%94%20I%27d%20like%20to%20book%20an%20appointment%20at%20Sidhu%20Colony.",
    ctaNote: "Direct WhatsApp booking: +91 87289 91990 · Instagram: @teji_barber",
    secondaryLabel: "Academy Enquiry",
    secondaryHref: "#academy",
    servicesTitle: "Salon & Academy Tracks",
    services: [
      {
        num: "01",
        title: "Signature Cuts & Fades",
        desc: "Precision scissor work, clean skin fades, and modern styling tailored to your look.",
      },
      {
        num: "02",
        title: "Beard & Grooming",
        desc: "Structured beard shaping, hot-towel rituals, and complete grooming packages.",
      },
      {
        num: "03",
        title: "Unisex Hair & Colour",
        desc: "Hair treatments, smoothening, colouring, and occasion styling for men and women.",
      },
      {
        num: "04",
        title: "Barber & Salon Academy",
        desc: "Practical studio training covering cutting fundamentals, tools, hygiene, and client consultation.",
      },
    ],
    locationsTitle: "Patiala Studio",
    locationsIntro: "Connect on WhatsApp or follow @teji_barber for walk-in hours and studio updates.",
    locations: [
      {
        city: "Patiala",
        address: "Sidhu Colony, Patiala",
        badge: "Salon & Academy",
      },
    ],
    featureBand: {
      id: "academy",
      eyebrow: "TEJI BARBER ACADEMY",
      title: "Train on the floor with practical studio mentorship.",
      desc: "Interested in building a career in barbering and unisex hair styling? Message us directly on WhatsApp to ask about upcoming Patiala batch schedules.",
      ctaLabel: "Enquire About Academy Batches",
      ctaHref: "https://wa.me/918728991990?text=Hi%20Teji%20Barber%20Academy%20%E2%80%94%20please%20share%20course%20and%20batch%20details.",
    },
    stickyMobileCta: {
      label: "WhatsApp Teji Barber · +91 87289 91990",
      href: "https://wa.me/918728991990?text=Hi%20Teji%20Barber%20team%20%E2%80%94%20I%27d%20like%20to%20book%20a%20slot.",
    },
  },
  {
    slug: "dallas-mobile-details",
    theme: "matte-charcoal-steel",
    brandName: "Dallas Mobile Details",
    subtitle: "Mobile Detailing & Ceramic Coating — DFW",
    tagline: "Showroom-grade mobile detailing, ceramic coating, PPF, paint correction, and window tinting delivered across Dallas, TX & DFW — open daily 7 AM–11 PM.",
    eyebrow: "DALLAS, TX & DFW · OPEN DAILY 7 AM–11 PM",
    ctaLabel: "Call (682) 274-6409",
    ctaHref: "tel:+16822746409",
    ctaNote: "Direct phone: (682) 274-6409 · Email: contact@dallasmobiledetails.com",
    secondaryLabel: "Email for Quote",
    secondaryHref: "mailto:contact@dallasmobiledetails.com?subject=Instant%20Mobile%20Detailing%20Quote",
    servicesTitle: "Mobile Detailing & Protection",
    services: [
      {
        num: "01",
        title: "Mobile Detailing · From $149",
        desc: "Convenient at-home or office exterior and interior detailing brought directly to your driveway across Dallas & DFW.",
      },
      {
        num: "02",
        title: "Ceramic Coating · From $529",
        desc: "Hydrophobic surface protection engineered for deep gloss, UV shielding, and easier maintenance.",
      },
      {
        num: "03",
        title: "Paint Protection Film (PPF)",
        desc: "Clear self-healing impact barrier protecting front ends and high-wear panels from highway debris.",
      },
      {
        num: "04",
        title: "Paint Correction & Window Tinting",
        desc: "Machine polishing to remove swirls and oxidation alongside heat-rejecting automotive window film.",
      },
    ],
    locationsTitle: "Service Area & Hours",
    locationsIntro: "On-site mobile appointments available seven days a week, 7 AM–11 PM.",
    locations: [
      {
        city: "Dallas, TX & DFW",
        address: "Mobile unit serving Dallas–Fort Worth · Open daily 7 AM–11 PM",
        badge: "Mobile Studio",
      },
    ],
    featureBand: {
      id: "quote",
      eyebrow: "INSTANT MOBILE QUOTE",
      title: "Book your driveway slot in Dallas & DFW.",
      desc: "Call (682) 274-6409 or email contact@dallasmobiledetails.com with your vehicle type and preferred service to lock in a same-day or weekend time slot.",
      ctaLabel: "Request Quote by Email",
      ctaHref: "mailto:contact@dallasmobiledetails.com?subject=Mobile%20Detailing%20Quote%20Request",
    },
    stickyMobileCta: {
      label: "Call Dallas Mobile Details · (682) 274-6409",
      href: "tel:+16822746409",
    },
  },
  {
    slug: "finedetailing-scottsdale",
    theme: "desert-slate-bronze",
    brandName: "FineDetailing",
    subtitle: "Luxury Ceramic, PPF & Paint Restoration — Scottsdale",
    tagline: "15+ years of precision automotive ceramic coating, PPF, window tint, paint restoration, and detailing tailored for Scottsdale, AZ.",
    eyebrow: "SCOTTSDALE, AZ · 15+ YEARS EXPERIENCE",
    ctaLabel: "Call 480-332-6654",
    ctaHref: "tel:+14803326654",
    ctaNote: "Direct line: 480-332-6654 · Email: finedetailingaz@gmail.com",
    secondaryLabel: "Email FineDetailing",
    secondaryHref: "mailto:finedetailingaz@gmail.com?subject=Scottsdale%20Ceramic%20%2F%20PPF%20Enquiry",
    servicesTitle: "Protection & Restoration",
    services: [
      {
        num: "01",
        title: "Ceramic Coating · From $899",
        desc: "Multi-layer desert-ready protection engineered for intense Arizona sun, gloss depth, and chemical resistance.",
      },
      {
        num: "02",
        title: "Paint Protection Film (PPF)",
        desc: "Precision-installed clear film shielding paintwork from gravel rash and highway wear.",
      },
      {
        num: "03",
        title: "Window Tint",
        desc: "UV and heat-rejection automotive window tint built for year-round comfort in Scottsdale.",
      },
      {
        num: "04",
        title: "Paint Restoration & Auto Detailing",
        desc: "Dedicated paint restoration to refine clarity alongside thorough interior and exterior auto detailing.",
      },
    ],
    locationsTitle: "Scottsdale Studio",
    locationsIntro: "Over 15 years of hands-on vehicle care serving Scottsdale drivers.",
    locations: [
      {
        city: "Scottsdale, AZ",
        address: "Scottsdale, Arizona · 480-332-6654",
        badge: "15+ Years",
      },
    ],
    featureBand: {
      id: "consultation",
      eyebrow: "BOOK AN INSPECTION",
      title: "Protect your finish with FineDetailing.",
      desc: "Reach out directly at 480-332-6654 or finedetailingaz@gmail.com for Ceramic Coating, PPF, Window Tint, or Paint Restoration availability.",
      ctaLabel: "Email finedetailingaz@gmail.com",
      ctaHref: "mailto:finedetailingaz@gmail.com?subject=FineDetailing%20Consultation%20Request",
    },
    stickyMobileCta: {
      label: "Call FineDetailing · 480-332-6654",
      href: "tel:+14803326654",
    },
  },
  {
    slug: "prestige-ppf",
    theme: "british-motorsport",
    brandName: "Prestige PPF",
    subtitle: "Paint Protection Film & Detailing — UK",
    tagline: "Specialist Paint Protection Film and surface care across West London, Central London, and Birmingham.",
    eyebrow: "LONDON & BIRMINGHAM · UK",
    ctaLabel: "WhatsApp +44 7876 556656",
    ctaHref: "https://wa.me/447876556656?text=Hi%20Prestige%20PPF%20team%20%E2%80%94%20I%27d%20like%20to%20enquire%20about%20PPF%20availability.",
    ctaNote: "WhatsApp: +44 7876 556656 · Email: info@prestigeppf.co.uk",
    secondaryLabel: "View UK Studios",
    secondaryHref: "#locations",
    servicesTitle: "PPF & Surface Protection",
    services: [
      {
        num: "01",
        title: "Full-Body PPF",
        desc: "Seamless optically clear paint protection film wrapped cleanly across exterior body panels.",
      },
      {
        num: "02",
        title: "Front-End Protection",
        desc: "Targeted impact film for bumpers, bonnets, wings, and mirror caps against UK motorway chips.",
      },
      {
        num: "03",
        title: "Stealth / Satin Finishes",
        desc: "Transform factory gloss paint into a refined satin finish with durable self-healing protection.",
      },
      {
        num: "04",
        title: "Surface Preparation & Detailing",
        desc: "Controlled decontamination and machine finishing before film application for crisp edge clarity.",
      },
    ],
    locationsTitle: "Three UK Studio Locations",
    locationsIntro: "Select your preferred studio in London or Birmingham before booking on WhatsApp.",
    locations: [
      {
        city: "West London",
        address: "Hounslow TW3 4BE",
        badge: "Flagship",
      },
      {
        city: "Central London",
        address: "259 Old Marylebone Rd NW1 5RA",
        badge: "Studio",
      },
      {
        city: "Birmingham",
        address: "Sutton Coldfield B76 1AH",
        badge: "Studio",
      },
    ],
    featureBand: {
      id: "enquire",
      eyebrow: "BOOK YOUR STUDIO CONSULTATION",
      title: "Speak directly with Prestige PPF.",
      desc: "Message +44 7876 556656 on WhatsApp or email info@prestigeppf.co.uk with your vehicle model and preferred studio location.",
      ctaLabel: "Email info@prestigeppf.co.uk",
      ctaHref: "mailto:info@prestigeppf.co.uk?subject=Prestige%20PPF%20Booking%20Enquiry",
    },
    stickyMobileCta: {
      label: "WhatsApp Prestige PPF · +44 7876 556656",
      href: "https://wa.me/447876556656?text=Hi%20Prestige%20PPF%20team%20%E2%80%94%20I%27d%20like%20to%20request%20a%20PPF%20quote.",
    },
  },
];

function themeTokens(theme) {
  if (theme === "matte-charcoal-steel") {
    return {
      bg: "#111317",
      surface: "#1a1e25",
      surfaceAlt: "#232934",
      ink: "#f1f5f9",
      muted: "#a8b3c2",
      accent: "#3b82f6",
      accentText: "#ffffff",
      signal: "#60a5fa",
      rule: "rgba(241,245,249,0.14)",
    };
  }
  if (theme === "desert-slate-bronze") {
    return {
      bg: "#171614",
      surface: "#211f1c",
      surfaceAlt: "#2c2924",
      ink: "#f4efe6",
      muted: "#b8ae9e",
      accent: "#c89b6e",
      accentText: "#171614",
      signal: "#d8ae82",
      rule: "rgba(244,239,230,0.14)",
    };
  }
  if (theme === "british-motorsport") {
    return {
      bg: "#0e1013",
      surface: "#171a1f",
      surfaceAlt: "#21262d",
      ink: "#f3f4f6",
      muted: "#adb5c0",
      accent: "#e5e7eb",
      accentText: "#0e1013",
      signal: "#d94528",
      rule: "rgba(229,231,235,0.15)",
    };
  }
  if (theme === "charcoal-ivory-editorial") {
    return {
      bg: "#161513",
      surface: "#201e1a",
      surfaceAlt: "#2b2822",
      ink: "#f4efe6",
      muted: "#b9b0a1",
      accent: "#f4efe6",
      accentText: "#161513",
      signal: "#d07052",
      rule: "rgba(244,239,230,0.14)",
    };
  }
  if (theme === "monochrome-barber") {
    return {
      bg: "#0e0e0e",
      surface: "#181818",
      surfaceAlt: "#242424",
      ink: "#f5f5f5",
      muted: "#a8a8a8",
      accent: "#f5f5f5",
      accentText: "#0e0e0e",
      signal: "#e0e0e0",
      rule: "rgba(245,245,245,0.16)",
    };
  }
  if (theme === "obsidian-auto") {
    return {
      bg: "#0c0d10",
      surface: "#16181e",
      surfaceAlt: "#1e212a",
      ink: "#f4f5f7",
      muted: "#a5acb8",
      accent: "#d1d5db",
      accentText: "#0c0d10",
      signal: "#e05a3f",
      rule: "rgba(244,245,247,0.14)",
    };
  }
  if (theme === "motorsport-editorial") {
    return {
      bg: "#12110f",
      surface: "#1c1a17",
      surfaceAlt: "#26231e",
      ink: "#f5f1ea",
      muted: "#b5aea1",
      accent: "#c8371c",
      accentText: "#ffffff",
      signal: "#e0694d",
      rule: "rgba(245,241,234,0.14)",
    };
  }
  return {
    bg: "#f4efe6",
    surface: "#fcfaf5",
    surfaceAlt: "#ebe3d5",
    ink: "#1a1815",
    muted: "#5f5a51",
    accent: "#1a1815",
    accentText: "#fcfaf5",
    signal: "#9a3f28",
    rule: "rgba(26,24,21,0.14)",
  };
}

/**
 * Render a standalone, mobile-responsive bespoke HTML concept preview
 * with zero external paid CDNs and a mandatory WEBORA concept banner.
 */
export function buildClientPreviewHtml(spec, fonts = {}) {
  const t = themeTokens(spec.theme);
  const fontFaceCss =
    fonts.spaceGrotesk && fonts.dmSans
      ? `
    @font-face {
      font-family: "Space Grotesk";
      src: url("${fonts.spaceGrotesk}") format("woff2");
      font-weight: 300 700;
      font-display: swap;
    }
    @font-face {
      font-family: "DM Sans";
      src: url("${fonts.dmSans}") format("woff2");
      font-weight: 300 700;
      font-display: swap;
    }`
      : "";

  const locationsId = spec.slug === "q3-detailers" ? "studios" : "locations";
  const hasManyLocations = spec.locations.length > 3;

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(spec.brandName)} — Concept Preview by WEBORA</title>
  <style>
    ${fontFaceCss}
    :root {
      --bg: ${t.bg};
      --surface: ${t.surface};
      --surface-alt: ${t.surfaceAlt};
      --ink: ${t.ink};
      --muted: ${t.muted};
      --accent: ${t.accent};
      --accent-text: ${t.accentText};
      --signal: ${t.signal};
      --rule: ${t.rule};
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html { scroll-behavior: smooth; }
    body {
      background: var(--bg);
      color: var(--ink);
      font-family: "DM Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      line-height: 1.55;
      padding-bottom: ${spec.stickyMobileCta ? "68px" : "0"};
    }
    .preview-banner {
      background: #b3321a;
      color: #f8f5ef;
      font-family: "Space Grotesk", Arial, sans-serif;
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.12em;
      text-transform: uppercase;
      text-align: center;
      padding: 8px 16px;
    }
    .preview-banner a { color: #fff; text-decoration: underline; }
    header.nav {
      max-width: 1200px;
      margin: 0 auto;
      padding: 20px 24px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 16px;
      border-bottom: 1px solid var(--rule);
    }
    .brand {
      font-family: "Space Grotesk", Arial, sans-serif;
      font-weight: 700;
      font-size: 18px;
      letter-spacing: -0.02em;
    }
    .nav-links { display: flex; gap: 18px; align-items: center; }
    .nav-links a:not(.btn) {
      color: var(--muted);
      text-decoration: none;
      font-size: 14px;
      font-weight: 500;
    }
    .btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 13px 24px;
      border-radius: 999px;
      font-family: "Space Grotesk", Arial, sans-serif;
      font-weight: 600;
      font-size: 14px;
      text-decoration: none;
      background: var(--accent);
      color: var(--accent-text);
      border: 1px solid var(--accent);
      cursor: pointer;
    }
    .btn-outline {
      background: transparent;
      color: var(--ink);
      border: 1px solid var(--rule);
    }
    main { max-width: 1200px; margin: 0 auto; padding: 0 24px; }
    .hero {
      padding: 72px 0 64px;
      border-bottom: 1px solid var(--rule);
      display: grid;
      grid-template-columns: minmax(0, 1.35fr) minmax(260px, 0.65fr);
      gap: 40px;
      align-items: end;
    }
    .eyebrow {
      font-family: "Space Grotesk", Arial, sans-serif;
      font-size: 12px;
      font-weight: 700;
      letter-spacing: 0.14em;
      text-transform: uppercase;
      color: var(--signal);
      margin-bottom: 16px;
    }
    h1 {
      font-family: "Space Grotesk", Arial, sans-serif;
      font-size: clamp(36px, 5.4vw, 66px);
      line-height: 1.03;
      letter-spacing: -0.04em;
      margin-bottom: 18px;
    }
    .hero p { font-size: 18px; color: var(--muted); max-width: 640px; }
    .cta-row { display: flex; flex-wrap: wrap; gap: 12px; margin-top: 28px; }
    .cta-note { font-size: 12px; color: var(--muted); margin-top: 10px; }
    .hero-card {
      background: var(--surface);
      border: 1px solid var(--rule);
      border-radius: 12px;
      padding: 24px;
    }
    .hero-card small {
      display: block;
      font-family: "Space Grotesk", Arial, sans-serif;
      font-size: 11px;
      letter-spacing: 0.12em;
      text-transform: uppercase;
      color: var(--signal);
      margin-bottom: 8px;
    }
    .hero-card strong {
      display: block;
      font-family: "Space Grotesk", Arial, sans-serif;
      font-size: 20px;
      margin-bottom: 6px;
    }
    section.block {
      padding: 64px 0;
      border-bottom: 1px solid var(--rule);
    }
    h2 {
      font-family: "Space Grotesk", Arial, sans-serif;
      font-size: clamp(26px, 3.2vw, 40px);
      letter-spacing: -0.03em;
      margin-bottom: 12px;
    }
    .section-intro { color: var(--muted); max-width: 640px; margin-bottom: 28px; }
    .grid-4 {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(230px, 1fr));
      gap: 16px;
    }
    .card {
      background: var(--surface);
      border: 1px solid var(--rule);
      border-radius: 10px;
      padding: 24px;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .card-num {
      font-family: "Space Grotesk", Arial, sans-serif;
      font-size: 12px;
      font-weight: 700;
      color: var(--signal);
      letter-spacing: 0.1em;
    }
    .card h3 {
      font-family: "Space Grotesk", Arial, sans-serif;
      font-size: 20px;
      letter-spacing: -0.02em;
    }
    .card p { font-size: 14px; color: var(--muted); }
    .loc-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(${hasManyLocations ? "220px" : "260px"}, 1fr));
      gap: 14px;
    }
    .loc-card {
      background: var(--surface);
      border: 1px solid var(--rule);
      border-radius: 10px;
      padding: 20px;
      text-align: left;
      color: var(--ink);
      cursor: pointer;
    }
    .loc-card.active { border-color: var(--signal); background: var(--surface-alt); }
    .loc-badge {
      display: inline-block;
      font-family: "Space Grotesk", Arial, sans-serif;
      font-size: 10px;
      font-weight: 700;
      letter-spacing: 0.1em;
      text-transform: uppercase;
      color: var(--signal);
      margin-bottom: 8px;
    }
    .feature-band {
      background: var(--surface);
      border: 1px solid var(--rule);
      border-left: 4px solid var(--signal);
      border-radius: 12px;
      padding: 40px 36px;
      margin: 56px 0;
    }
    footer {
      max-width: 1200px;
      margin: 0 auto;
      padding: 28px 24px 44px;
      display: flex;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 12px;
      font-size: 13px;
      color: var(--muted);
    }
    .sticky-mobile {
      display: none;
      position: fixed;
      left: 0;
      right: 0;
      bottom: 0;
      padding: 12px 16px;
      background: var(--bg);
      border-top: 1px solid var(--rule);
      z-index: 20;
    }
    .sticky-mobile .btn { width: 100%; }
    @media (max-width: 780px) {
      .hero { grid-template-columns: 1fr; padding: 48px 0 40px; }
      .nav-links a.hide-sm { display: none; }
      .sticky-mobile { display: ${spec.stickyMobileCta ? "block" : "none"}; }
      .feature-band { padding: 28px 22px; }
    }
  </style>
</head>
<body>
  <div class="preview-banner">CONCEPT PREVIEW BY WEBORA &mdash; <a href="https://webora.design">webora.design</a></div>

  <header class="nav">
    <div class="brand">${escapeHtml(spec.brandName)}</div>
    <nav class="nav-links" aria-label="Preview navigation">
      <a class="hide-sm" href="#services">Services</a>
      <a class="hide-sm" href="#${locationsId}">Locations</a>
      <a class="btn" href="${escapeHtml(spec.ctaHref)}">${escapeHtml(spec.ctaLabel)}</a>
    </nav>
  </header>

  <main>
    <section class="hero">
      <div>
        <div class="eyebrow">${escapeHtml(spec.eyebrow)}</div>
        <h1>${escapeHtml(spec.brandName)}</h1>
        <p>${escapeHtml(spec.tagline)}</p>
        <div class="cta-row">
          <a class="btn" href="${escapeHtml(spec.ctaHref)}">${escapeHtml(spec.ctaLabel)}</a>
          <a class="btn btn-outline" href="${escapeHtml(spec.secondaryHref)}">${escapeHtml(spec.secondaryLabel)}</a>
        </div>
        <div class="cta-note">${escapeHtml(spec.ctaNote)}</div>
      </div>
      <aside class="hero-card">
        <small>Primary Focus</small>
        <strong>${escapeHtml(spec.subtitle)}</strong>
        <p style="font-size:14px;color:var(--muted);margin-bottom:14px">Mobile-first layout engineered to turn local discovery into direct enquiries.</p>
        <small>Flagship Location</small>
        <div style="font-size:15px;font-weight:600">${escapeHtml(spec.locations[0].address)}</div>
      </aside>
    </section>

    <section class="block" id="services">
      <div class="eyebrow">Services</div>
      <h2>${escapeHtml(spec.servicesTitle)}</h2>
      <div class="grid-4" style="margin-top:24px">
        ${spec.services
          .map(
            (svc) => `<article class="card">
          <div class="card-num">${escapeHtml(svc.num)}</div>
          <h3>${escapeHtml(svc.title)}</h3>
          <p>${escapeHtml(svc.desc)}</p>
        </article>`,
          )
          .join("\n        ")}
      </div>
    </section>

    <section class="block" id="${locationsId}">
      <div class="eyebrow">Locations</div>
      <h2>${escapeHtml(spec.locationsTitle)}</h2>
      <p class="section-intro">${escapeHtml(spec.locationsIntro)}</p>
      <div class="loc-grid">
        ${spec.locations
          .map(
            (loc, i) => `<button type="button" class="loc-card${i === 0 ? " active" : ""}" data-city="${escapeHtml(loc.city)}">
          <span class="loc-badge">${escapeHtml(loc.badge)}</span>
          <div style="font-family:'Space Grotesk',sans-serif;font-size:18px;font-weight:700">${escapeHtml(loc.city)}</div>
          <div style="font-size:13px;color:var(--muted);margin-top:4px">${escapeHtml(loc.address)}</div>
        </button>`,
          )
          .join("\n        ")}
      </div>
    </section>

    <section class="feature-band" id="${escapeHtml(spec.featureBand.id)}">
      <div class="eyebrow">${escapeHtml(spec.featureBand.eyebrow)}</div>
      <h2>${escapeHtml(spec.featureBand.title)}</h2>
      <p class="section-intro" style="margin-bottom:22px">${escapeHtml(spec.featureBand.desc)}</p>
      <a class="btn" href="${escapeHtml(spec.featureBand.ctaHref)}">${escapeHtml(spec.featureBand.ctaLabel)}</a>
    </section>
  </main>

  <footer>
    <span>${escapeHtml(spec.brandName)} &middot; ${escapeHtml(spec.locations[0].address)}</span>
    <span>Concept preview prepared by WEBORA &middot; webora.design</span>
  </footer>

  ${
    spec.stickyMobileCta
      ? `<div class="sticky-mobile"><a class="btn" href="${escapeHtml(spec.stickyMobileCta.href)}">${escapeHtml(spec.stickyMobileCta.label)}</a></div>`
      : ""
  }

  <script>
    document.addEventListener("click", function (event) {
      var card = event.target.closest(".loc-card");
      if (!card) return;
      document.querySelectorAll(".loc-card").forEach(function (el) { el.classList.remove("active"); });
      card.classList.add("active");
    });
  </script>
</body>
</html>
`;
}

async function main() {
  await mkdir(PREVIEWS_DIR, { recursive: true });
  const fonts = {
    spaceGrotesk: await toDataUri(
      path.join(PUBLIC_DIR, "fonts", "space-grotesk-latin.woff2"),
      "font/woff2",
    ),
    dmSans: await toDataUri(
      path.join(PUBLIC_DIR, "fonts", "dm-sans-latin.woff2"),
      "font/woff2",
    ),
  };

  const browser = await chromium.launch();
  try {
    for (const spec of PREVIEW_SPECS) {
      const folder = path.join(PREVIEWS_DIR, spec.slug);
      await mkdir(folder, { recursive: true });
      const htmlPath = path.join(folder, "index.html");
      const desktopPng = path.join(folder, "preview-desktop.png");
      const mobilePng = path.join(folder, "preview-mobile.png");

      const html = buildClientPreviewHtml(spec, fonts);
      await writeFile(htmlPath, html, "utf8");

      const desktopPage = await browser.newPage({
        viewport: { width: 1440, height: 900 },
        deviceScaleFactor: 1,
      });
      await desktopPage.setContent(html, { waitUntil: "load" });
      await desktopPage.evaluate(() => document.fonts.ready);
      await desktopPage.screenshot({ path: desktopPng, fullPage: false });
      await desktopPage.close();

      const mobilePage = await browser.newPage({
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 1,
      });
      await mobilePage.setContent(html, { waitUntil: "load" });
      await mobilePage.evaluate(() => document.fonts.ready);
      await mobilePage.screenshot({ path: mobilePng, fullPage: false });
      await mobilePage.close();

      const [hi, di, mi] = await Promise.all([
        stat(htmlPath),
        stat(desktopPng),
        stat(mobilePng),
      ]);
      console.log(
        `Preview built [${spec.slug}]: index.html (${hi.size} B) | preview-desktop.png (${di.size} B) | preview-mobile.png (${mi.size} B)`,
      );
    }
  } finally {
    await browser.close();
  }
}

const isDirectRun =
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
