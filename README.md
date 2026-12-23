# Healthcare Pest Reference

A national authoritative reference for U.S. healthcare pest control compliance.
Published at https://healthcarepestreference.org.

## What This Is

A reference work mapping federal, state, accrediting body, and recognized
authority pest control compliance requirements for hospitals, critical access
hospitals, skilled nursing facilities, ambulatory surgery centers, hospices,
behavioral health facilities, rehabilitation facilities, and pediatric
facilities. Every requirement anchored to a primary source. Every commonly-
circulated claim that has been investigated and disconfirmed is explicitly
catalogued.

Maintained by Trenton L. Frazer, Board Certified Entomologist (BCE #B3413,
General Entomology specialty), MS Entomology, University of Florida.

## Stack

- **Astro** static site generator
- **Markdown** content with strict frontmatter schema validation
- **Cloudflare Pages** hosting

## Local Development

```sh
npm install
npm run dev
```

Open http://localhost:4321 to preview.

## Adding a New Authority Page

1. Create a new Markdown file in `src/content/authorities/`
2. Use the frontmatter schema defined in `src/content/config.ts`
3. Follow the body structure of existing authority pages
4. Commit and push — Cloudflare Pages rebuilds automatically

Two frontmatter dates carry meaning beyond the page itself:

- `last_verified` — the date the operator last checked the page against the
  primary source. It feeds the citation block, the sitemap `lastmod`, and
  `Article.dateModified`. Leave it out rather than guess; the page will then
  show `[VERIFICATION DATE NOT RECORDED]`. Update it only after a real check.
- `date_published` — the date the page first went live. Feeds
  `Article.datePublished`. Existing pages carry the date of the commit that
  first added them.

## Content Collections

- `src/content/authorities/` — one page per regulatory authority, at
  `/authorities/<slug>/`. `related_authorities` (3–5 `{ slug, why }` entries)
  drives the Related Authorities list; an unknown slug fails the build.
  `summary` is the one-line orientation on the hub. `seo_title` and
  `meta_description` override the title tag and description without
  changing the H1.
- `src/content/deficiencies/` — one page per survey tag or Element of
  Performance, at `/deficiencies/<slug>/`. `governing_authorities` and
  `related_deficiencies` are validated the same way. `content_pending: true`
  marks a page that still carries a `[CONTENT PENDING …]` marker.
- `src/content/topics/` — cross-authority questions, at `/topics/<slug>/`.

## Build Checks

```sh
npm run check     # astro check: type-checks pages, components, and the schema.org builders
npm run build     # astro build, then validates JSON-LD and internal links in dist/
```

Structured data is typed against `schema-dts` (the schema.org vocabulary) at
build time and re-parsed from `dist/` after the build by
`scripts/validate-jsonld.mjs`. `scripts/check-links.mjs` fails the build on
any broken internal link or a page missing from the sitemap.

## Server-Side Code

The site is static except for three Cloudflare Pages Functions in `functions/api/`:

- `subscribe` and `unsubscribe` manage the Regulatory Update Register in Resend
  (contacts only; broadcasts are sent by the operator from Resend).
- `contact` forwards a consulting-page inquiry to the operator by email.

They read their configuration from Pages environment variables. See
`.dev.vars.example` for the full list. Until those are set, the forms report
that they are unavailable; nothing on the site is gated on them.

## Deployment

See [DEPLOYMENT_GUIDE.md](./DEPLOYMENT_GUIDE.md) for step-by-step deployment
instructions.

## Methodology

See https://healthcarepestreference.org/methodology/ for the source tier
hierarchy, confidence ratings, and the explicit list of investigated-and-
disconfirmed claims.

## License

Content © 2026 Trenton L. Frazer. The reference content is published for
educational and reference use. Citations should be verified against primary
sources for litigation-grade applications.

## Markdown copies for AI agents

Every page also answers in Markdown: `/tools/` at `/tools.md`, the home page at
`/index.md` (Trent, 2026-12-23: every page, now and going forward). The build makes
them from the finished pages (`scripts/build-md.mjs`, last step of `postbuild`), so a
new page gets one with no extra work. Never write or commit a page's `.md` by hand.
The build fails if a page has almost no text or loses more than 1% of its words.
Keep page text in the HTML: text a script writes in the browser is not in the copy.
Pages that get no copy are listed with a reason in `scripts/build-md.json`.
The same script runs on all the sister sites; carry a fix to each of them.
