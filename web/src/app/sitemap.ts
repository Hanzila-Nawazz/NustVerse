import type { MetadataRoute } from "next";
import { docsHref, docsPages } from "@/lib/docs/pages";
import { site } from "@/lib/site";

/** Only the pages that work without signing in. */
export default function sitemap(): MetadataRoute.Sitemap {
  return ["/", "/schools", site.docs.href, ...docsPages.map((page) => docsHref(page.slug))].map((path) => ({ url: `${site.url}${path}` }));
}
