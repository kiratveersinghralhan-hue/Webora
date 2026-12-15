import { projects, type ProjectStatus } from "./studio";

/** Plain-language status for search snippets (never invented outcomes). */
const statusPhrase = {
  LIVE: "Live website case study by Webora.",
  "CASE STUDY": "Website case study by Webora.",
  "IN PROGRESS": "Website in progress, designed and built by Webora.",
  CONCEPT: "Website concept explored by Webora.",
} as const satisfies Record<ProjectStatus, string>;

/** Legacy routes that stay live but consolidate onto a canonical route. */
const aliases: Record<string, string> = { "/diwali-gifts": "/memory-gifts" };

/**
 * Canonical route in GitHub Pages directory form: aliases folded onto their
 * canonical route and a trailing slash on every non-root route.
 */
export function canonicalPath(path: string) {
  const route = path.replace(/\/+$/, "") || "/";
  const target = aliases[route] ?? route;
  return target === "/" ? "/" : `${target}/`;
}

const serviceNames = [
  "Web Design",
  "Landing Pages",
  "E-Commerce",
  "Custom Interactive Websites",
  "Memory Gift Websites",
];

/** Organization + ProfessionalService JSON-LD; urls only when a site origin is set. */
export function structuredData(origin?: string) {
  const sameAs = ["https://www.instagram.com/webora.web.design/"];
  const email = "kiratveersinghralhan@gmail.com";
  const telephone = "+919814800017";
  return [
    {
      "@context": "https://schema.org",
      "@type": "Organization",
      name: "Webora",
      description: "Web Design Studio",
      email,
      telephone,
      sameAs,
      ...(origin ? { url: origin } : {}),
    },
    {
      "@context": "https://schema.org",
      "@type": "ProfessionalService",
      name: "Webora",
      description:
        "Independent web design and development studio for businesses: business websites, landing pages, online stores, custom interactive websites and Memory Gift websites.",
      ...(origin ? { url: `${origin}/` } : {}),
      telephone,
      email,
      address: { "@type": "PostalAddress", addressCountry: "IN" },
      areaServed: ["India", "Worldwide"],
      sameAs,
      hasOfferCatalog: {
        "@type": "OfferCatalog",
        name: "Webora services",
        itemListElement: serviceNames.map((name) => ({
          "@type": "Offer",
          itemOffered: { "@type": "Service", name },
        })),
      },
    },
  ];
}

export function metadata(path: string) {
  const pages: Record<string, [string, string, string?]> = {
    "/": [
      "Premium Web Design & Development Studio",
      "Webora designs and develops distinctive, responsive websites for businesses: business websites, online stores, landing pages and custom interactive experiences.",
    ],
    "/work": [
      "Website Design Work & Case Studies",
      "Explore Webora website work: Harvester Parts, Gloss Boss and VEYRATH, with case studies and live websites.",
    ],
    "/services": [
      "Web Design & Development Services",
      "Business websites, landing pages, e-commerce, website redesigns and custom interactive experiences, each scoped around your business.",
    ],
    "/studio": [
      "About the Studio",
      "Meet the thinking behind Webora: business-first strategy, custom design and purposeful, responsive digital experiences.",
    ],
    "/start-project": [
      "Start a Website Project",
      "Tell Webora about your business and website goals in a short six-step brief, and start a considered project conversation.",
    ],
    "/memory-gifts": [
      "Memory Gifts",
      "Personal gift websites from ₹999. After discussion and work begins, preview in under 60 minutes and receive your gift website within 90 minutes.",
      "Memory Gifts — Custom Keepsake Websites in 90 Minutes | Webora",
    ],
    "/privacy": [
      "Privacy Policy",
      "How Webora handles your enquiry, contact details, optional saved drafts and privacy choices.",
    ],
  };
  const project = projects.find((p) => path === `/work/${p.slug}`);
  if (project) {
    const lead =
      project.description === project.tagline
        ? project.tagline
        : `${project.tagline} ${project.description}`;
    const kind =
      project.status === "CONCEPT" ? "Website Concept" : "Website Case Study";
    return {
      title: `${project.name}: ${kind} — WEBORA`,
      description: `${lead} ${statusPhrase[project.status]}`,
    };
  }
  const [name, description, fullTitle] = pages[aliases[path] ?? path] || [
    "Page Not Found",
    "Find your way back to the Webora studio.",
  ];
  return { title: fullTitle ?? `${name} — WEBORA`, description };
}
