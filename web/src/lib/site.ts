export const site = {
  name: "NustVerse",
  tagline: "NUST course archive",
  url: "https://nustverse.tech",
  /** Home page title in search results and link previews. */
  title: "NustVerse: NUST past papers, notes and lab manuals",
  description:
    "Past papers, notes, and lab manuals organized by NUST course code. Search verified material from previous batches.",
  nav: [
    { href: "/browse", label: "Browse" },
    { href: "/contribute", label: "Upload" },
  ],
  /** School list page; the only browse entry that works before sign-in. */
  schools: { href: "/schools", label: "Schools" },
  docs: { href: "/docs", label: "Docs" },
  signIn: { href: "/auth", label: "Sign in" },
  repo: "https://github.com/Hanzila-Nawazz/NustVerse",
  apiDocs: "https://api.nustverse.tech/api/docs",
} as const;
