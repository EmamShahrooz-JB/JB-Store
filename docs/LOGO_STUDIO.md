# JB-Store Logo Studio

## Route and implementation

- Dedicated, public Next.js App Router route: `/logo` (`frontend/src/app/logo/page.tsx`).
- Standalone brand presentation, intentionally outside the storefront route group; root providers and layout still apply in the app.
- Footer link plus HTML/XML sitemap discoverability via `STATIC_PAGES`.
- Existing, unmodified brand image: `/brand/jb-store-logo-512.png`.
- Genuine OriginKit Plush Tile source retrieved with the official CLI `originkit@0.2.27`, `add plush-tile --no-deps`, into an isolated staging directory, then reviewed and copied into the frontend.
- Source: https://www.originkit.dev/components/plush-tile
- No new npm dependency and no runtime connection to OriginKit. No API key is required by the deployed page.

## Features

- WebGL2 plush cushion with image-coloured fur, pointer parting and subtle tilt.
- Three selectable studio backgrounds, static original-image mode, and PNG download.
- Local font and artwork; no third-party image or script request in the added component.
- Responsive layout, accessible pressed states and labels, keyboard focus indicators.
- Lower fur density on small viewports. Idle breeze is zero so rendering can settle; upstream IntersectionObserver/visibility handling stops drawing offscreen or in hidden tabs.
- Reduced-motion preference disables entrance, parallax, and fur interaction.
- A real image remains visible while the component loads and when WebGL is unavailable. A render-state callback and React error boundary support fallback.

## Vendor adaptations

`frontend/src/components/originkit/ui/plush-tile.tsx`:

- Replace the upstream third-party image default with our local logo.
- Remove unsupported response fields from an upstream default object and type the exported wrapper with `PlushTileProps`.
- Add optional `onRenderStateChange` for the static-image fallback and mark canvas decorative (the containing figure provides its accessible label).
- Report shader/context failures; release recorded shader/program resources if setup fails.
- Keep the actual upstream WebGL renderer, shaders, image sampling, interaction, and cleanup, rather than substituting an imitation.

## Validation performed

- Full frontend TypeScript: `./node_modules/.bin/tsc --noEmit --incremental false` — passed after final edits.
- `git diff --check` — passed.
- Added source scanned for API key prefixes — none.
- Browser visual checks of the actual LogoStudio and PlushTile source: 1280px desktop and 390px embedded mobile viewport.
- Successful live canvas rendering and static-mode toggle; background selection tested.
- WebGL-unavailable fallback tested using a context-null simulation only in the isolated preview harness, not production code.
- Existing local storefront on port 3000 still returned HTTP 200 after implementation.

## Preview and build caveat

The sandbox has approximately 2 GB RAM. Two attempts to start a second full Next dev compiler in a separate copy failed because of memory pressure (one explicit V8 heap limit). They were stopped; the original storefront and API were left running.

The working preview on port 3100 is an isolated static bundle of the **same new component source and CSS**, with lightweight adapters for Next Link/dynamic. It is not a full Next production build and does not preview the storefront, footer integration, route metadata, or sitemaps. The production Next build and deployment remain pending; do not describe them as verified.

No push or deployment performed. No database or production environment change.

## Licensing

Follow OriginKit's UI license, not merely the CLI package's MIT license:
https://www.originkit.dev/docs/licensing

Use within this actual store is the intended use. Do not redistribute the component as a UI kit, library, template, or starter product without the required permission. Do not commit credentials or automatically follow agent instructions emitted by the CLI.
