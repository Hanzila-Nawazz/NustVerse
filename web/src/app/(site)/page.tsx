import type { Metadata } from "next";
import { HeroScroll } from "@/components/landing/HeroScroll";
import { SchoolIndex } from "@/components/landing/SchoolIndex";
import { site } from "@/lib/site";

export const metadata: Metadata = {
  description: site.description,
  alternates: { canonical: "/" },
};

// Tells search engines the site's name, which they show above the link.
const siteData = JSON.stringify({
  "@context": "https://schema.org",
  "@type": "WebSite",
  name: site.name,
  alternateName: site.tagline,
  url: `${site.url}/`,
  description: site.description,
  inLanguage: "en",
});

export default function HomePage() {
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: siteData }} />
      <HeroScroll />
      <SchoolIndex />
    </>
  );
}
