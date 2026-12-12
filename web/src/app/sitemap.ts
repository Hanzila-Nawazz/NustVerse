import type { MetadataRoute } from "next";
import { site } from "@/lib/site";

/** Only the pages that work without signing in. */
export default function sitemap(): MetadataRoute.Sitemap {
  return [{ url: `${site.url}/` }, { url: `${site.url}/schools` }];
}
