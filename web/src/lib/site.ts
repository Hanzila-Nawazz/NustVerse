export const site = {
  name: "NustVerse",
  tagline: "The NUST academic archive",
  description:
    "A verified academic archive for NUST students. Find past papers, notes and slides by course, term and instructor.",
  nav: [
    { href: "/browse", label: "Browse" },
    { href: "/contribute", label: "Share" },
  ],
  signIn: { href: "/auth", label: "Sign in" },
  repo: "https://github.com/Hanzila-Nawazz/NustVerse",
  apiDocs: "https://api.nustverse.tech/api/docs",
} as const;
