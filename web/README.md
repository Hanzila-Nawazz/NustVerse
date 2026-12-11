# NustVerse web client

The student-facing web client for NustVerse, built with Next.js (App Router) and
TypeScript. This app is separate from `frontend/`, which is the deployed API.

## Current scope

**Assignment 3, Home page only.** The remaining sitemap routes (`/browse`,
`/contribute`, `/auth`, `/profile`) are linked but not implemented yet, so they
currently return 404. The home search form submits to `/browse?q=…` with a
native GET request, ready for the browse page.

## Run locally

Requires Node 22.19+ (Node 24 recommended) and npm 10+.

```sh
cd web
npm install
npm run dev
```

Open <http://localhost:3001>. The port matches the API's local CORS allowance
(`http://127.0.0.1:3001` and `http://localhost:3001` in the Compose/Kubernetes
local overlays). Use `127.0.0.1` or `localhost` consistently; the API treats
them as distinct origins.

Other commands:

```sh
npm run lint
npm run typecheck
npm run build
npm start
```

## API integration

The client is API-only against the existing gateway:

- Local: `http://127.0.0.1:8000/api/v1`
- Deployed: `https://api.nustverse.tech/api/v1`

`NEXT_PUBLIC_API_BASE_URL` can override the base URL at build time. No page on
this release calls the API yet. When `/browse` and `/auth` are added, tokens are
sent as `Authorization: Bearer` headers and the API's CORS list must include the
client origin.

## Design system

Defined once in `src/app/globals.css`:

| Token | Value | Use |
| --- | --- | --- |
| Canvas | `#F5F7FA` | Page background |
| Surface | `#FFFFFF` | Cards, header, forms |
| Text | `#0F1B29` | Primary copy |
| Muted | `#4E5F71` | Secondary copy |
| Academic Blue | `#165BA8` | Actions, accents, links |
| Blue hover | `#0F4480` | Hover state |
| Deep Navy | `#0D223A` | Hero overlay base, footer, CTA |
| Blue Tint | `#EAF2FB` | Subtle backgrounds, selection |
| Hairline | `#D5DEE7` | 1px borders |

- Sharp corners only (no border radius, no drop shadows).
- 1px hairline borders and 3px Academic Blue accent rules.
- IBM Plex Sans for text and headings; IBM Plex Mono for course codes, dates,
  formats, status labels and small uppercase metadata.
- Focus-visible is a 2px solid Academic Blue outline with a 3px offset, switched
  to white on navy surfaces.
- Mobile-first breakpoints at 560px, 760px, 820px, 860px and 900px; verified at
  375px, 768px and 1280px+.

## Structure

```
web/
├── src/app/
│   ├── layout.tsx        # fonts, metadata, skip link
│   ├── page.tsx          # Home page (static server component)
│   ├── page.module.css   # Home-specific styles
│   ├── globals.css       # tokens, reset, shared utilities
│   └── icon.svg          # favicon
├── src/components/       # SiteHeader, SiteFooter, Logo
├── src/lib/site.ts       # site name, nav and project links
└── src/assets/           # hero photograph
```

The home page is a static server component: no client JavaScript is needed for
search, navigation or layout.

## Accessibility

- Semantic landmarks: `header`, `nav`, `main`, `footer`, `section`, `article`.
- Skip-to-content link.
- Explicit `<label>` for the search input and a visible label on the form.
- Heading order `h1 → h2 → h3`.
- High-contrast palette; white-on-navy and body text both exceed WCAG AA.
- Keyboard-visible focus rings on every interactive element.
- Decorative hero overlay is hidden from assistive technology; the photograph is
  credited in the footer.
- Motion respects `prefers-reduced-motion`.

## Credits

- Campus photograph: [NUST](https://nust.edu.pk) (H-12 campus at sunset).
- Fonts: IBM Plex Sans and IBM Plex Mono via `next/font` (SIL Open Font License).
- Framework: Next.js 15 / React 19 (MIT).
