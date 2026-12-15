import { describe, expect, it } from "vitest";
import { canonicalPath, metadata, structuredData } from "../src/data/seo";
import { featuredProjects } from "../src/data/studio";

describe("canonical routes", () => {
  it("uses trailing slashes for non-root routes and folds the legacy gifts alias", () => {
    expect(canonicalPath("/")).toBe("/");
    expect(canonicalPath("/work")).toBe("/work/");
    expect(canonicalPath("/work/veyrath")).toBe("/work/veyrath/");
    expect(canonicalPath("/start-project/")).toBe("/start-project/");
    expect(canonicalPath("/memory-gifts")).toBe("/memory-gifts/");
    expect(canonicalPath("/diwali-gifts")).toBe("/memory-gifts/");
  });
  it("shares evergreen metadata between /memory-gifts and /diwali-gifts", () => {
    const memory = metadata("/memory-gifts");
    expect(memory.title).toBe(
      "Memory Gifts \u2014 Custom Keepsake Websites in 90 Minutes | Webora",
    );
    expect(metadata("/diwali-gifts")).toEqual(memory);
    expect(memory.description).toContain("90 minutes");
  });
});

describe("structured data", () => {
  it("emits Organization and ProfessionalService", () => {
    const [organization, service] = structuredData("https://webora.design");
    expect(organization["@type"]).toBe("Organization");
    expect(service["@type"]).toBe("ProfessionalService");
    expect(service).toMatchObject({
      url: "https://webora.design/",
      telephone: "+919814800017",
      address: { addressCountry: "IN" },
      areaServed: ["India", "Worldwide"],
    });
    expect(JSON.stringify(service)).toContain("Memory Gift Websites");
  });
  it("omits urls on preview builds without a site origin", () => {
    for (const item of structuredData()) expect(item).not.toHaveProperty("url");
  });
});

describe("homepage featured work", () => {
  it("shows only visual-ready projects", () => {
    expect(featuredProjects.map((p) => p.name)).toEqual([
      "Harvester Parts",
      "VEYRATH",
      "Gloss Boss",
    ]);
    expect(featuredProjects.every((p) => p.image)).toBe(true);
  });
});