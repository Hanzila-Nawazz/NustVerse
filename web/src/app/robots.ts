import type { MetadataRoute } from "next";
import { site } from "@/lib/site";

/** Private pages carry noindex instead of a block here: a crawler must be able to open a page to see it. */
export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: "*", allow: "/" }, sitemap: `${site.url}/sitemap.xml` };
}
