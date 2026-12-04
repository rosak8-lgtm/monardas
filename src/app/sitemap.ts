import type { MetadataRoute } from "next";
import { siteUrl } from "@/lib/seo";
import { pages, commercialPages } from "@/lib/pages";
export default function sitemap(): MetadataRoute.Sitemap {
  if (!siteUrl) return [];
  return [
    "",
    "contact",
    "hvac/scorecard",
    "hvac/free-pilot",
    "hvac/follow-up-playbook",
    "resources/hvac-weekly-estimate-review.html",
    ...Object.keys(commercialPages),
    ...Object.keys(pages),
  ].map((path) => ({
    url: new URL(`/${path}`, siteUrl).href,
    changeFrequency: "monthly" as const,
    priority:
      path === ""
        ? 1
        : ["ai", "hvac", "current-focus"].includes(path)
          ? 0.9
          : 0.6,
  }));
}
