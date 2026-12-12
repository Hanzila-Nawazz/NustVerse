import type { Metadata } from "next";
import { HeroScroll } from "@/components/landing/HeroScroll";
import { SchoolIndex } from "@/components/landing/SchoolIndex";
import { SignedInRedirect } from "@/components/landing/SignedInRedirect";
import { site } from "@/lib/site";

export const metadata: Metadata = {
  description: site.description,
  alternates: { canonical: "/" },
};

export default function HomePage() {
  return (
    <>
      <SignedInRedirect />
      <HeroScroll />
      <SchoolIndex />
    </>
  );
}
