import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { StaffSessionProvider } from "@/lib/staffSession";
import { site } from "@/lib/site";
import { themeBootScript } from "@/lib/theme";
import { DevDemoSession } from "@/components/DevDemoSession";
import { ScrollReveal } from "@/components/motion/ScrollReveal";
import "./globals.css";

// Self-hosted Latin subsets. Keeping the font files in the repo makes builds
// deterministic and avoids a runtime or build-time request to Google.
const sans = localFont({
  src: "../assets/fonts/ibm-plex-sans-var.woff2",
  weight: "100 700",
  style: "normal",
  variable: "--font-plex-sans",
  display: "swap",
});

const mono = localFont({
  src: [
    {
      path: "../assets/fonts/ibm-plex-mono-400.woff2",
      weight: "400",
      style: "normal",
    },
    {
      path: "../assets/fonts/ibm-plex-mono-500.woff2",
      weight: "500",
      style: "normal",
    },
    {
      path: "../assets/fonts/ibm-plex-mono-600.woff2",
      weight: "600",
      style: "normal",
    },
  ],
  variable: "--font-plex-mono",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL(site.url),
  title: {
    default: site.title,
    template: `%s · ${site.name}`,
  },
  description: site.description,
  applicationName: site.name,
  openGraph: {
    title: site.title,
    siteName: site.name,
    description: site.description,
    type: "website",
    locale: "en_PK",
  },
  twitter: { card: "summary_large_image" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f5f7fa" },
    { media: "(prefers-color-scheme: dark)", color: "#f5f7fa" },
  ],
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    // The boot script sets data-theme and the js class before hydration.
    <html lang="en" className={`${sans.variable} ${mono.variable}`} data-theme="light" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeBootScript }} />
      </head>
      <body>
        <a className="skipLink" href="#main">
          Skip to content
        </a>
        <StaffSessionProvider>
          <SiteHeader />
          <main id="main" tabIndex={-1}>
            {children}
          </main>
          <SiteFooter />
        </StaffSessionProvider>
        <ScrollReveal />
        <DevDemoSession />
      </body>
    </html>
  );
}
