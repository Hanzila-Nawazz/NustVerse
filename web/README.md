# NustVerse web client

The student-facing web client for NustVerse, built with Next.js (App Router) and
TypeScript. This app is separate from `frontend/`, which is the deployed API.

## Student flows

Use the archive search and filters to find published resources. Verified
students can download, bookmark, mark material helpful, report issues, and
submit files or links for review after completing their academic profile.

## Run locally

Requires Node 22.19+ (Node 24 recommended) and npm 10+.

```sh
cd web
npm ci
npm run dev
```

Open <http://127.0.0.1:3001>. The API treats `localhost` and `127.0.0.1`
as distinct origins. Use the same host in the browser, CORS allowlists, and
email callback configuration.

Other commands:

```sh
npm run lint
npm run typecheck
npm test
npm run build
npm start
```

## API integration

The browser calls the configured gateway directly. Set
`NEXT_PUBLIC_API_BASE_URL` at build time. The local default is
`http://127.0.0.1:8000/api/v1`; the deployed gateway is
`https://api.nustverse.tech/api/v1`. Allow the client origin in API and object
storage CORS. Email confirmation and password recovery links land on `/verify`.
The verification operation accepts link hashes. The current API has no numeric
email-code verification operation.

Catalogue filters send one ID per field. Use the campus selector to narrow the
school choices, then select a school. Tags are available on contributions and
resource details. Search has no dedicated campus or tag parameter.

File uploads go to the returned signed object URL. Finalization starts after
the signature expires. Keep the contribution page open or return to it in the
same tab to finish a staged submission. The profile lists review status after
submission.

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
│   ├── (site)/           # Home, browse, contribute and profile
│   ├── auth/             # Sign in and registration
│   ├── verify/           # Email confirmation and recovery
│   ├── globals.css       # tokens, reset, shared utilities
│   └── icon.svg          # favicon
├── src/components/       # SiteHeader, SiteFooter, Logo
├── src/lib/              # API client, validation and site links
└── src/assets/           # hero photograph
```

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
