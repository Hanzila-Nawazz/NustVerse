export const site = {
  name: "NustVerse",
  tagline: "NUST course archive",
  description:
    "Past papers, notes, and lab manuals organized by NUST course code. Search verified material from previous batches.",
  nav: [
    { href: "/browse", label: "Browse" },
    { href: "/contribute", label: "Share" },
    { href: "/profile", label: "Profile" },
  ],
  signIn: { href: "/auth", label: "Sign in" },
  repo: "https://github.com/Hanzila-Nawazz/NustVerse",
  apiDocs: "https://api.nustverse.tech/api/docs",
} as const;
