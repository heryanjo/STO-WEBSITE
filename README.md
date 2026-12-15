# Black Owl Ai Studio

Image and video generation studio — 38 models (8 image, 30 video) driven from
one prompt bar, each with its own settings, and every finished run kept in one
gallery. Built on the open-source OpenHiggsfield code base; every feature below
is unchanged, only the look is new.

## The look

- **A framed stage in a landscape.** The studio sits in a rounded frame cut
  into the scene it shows: crisp inside, the same scene blurred outside. Brand
  and key live in notches cut into the frame's top edge.
- **Dawn and Night.** Two rooms, one system. The toggle sits on the rail; the
  choice is remembered in this browser.
- **Five scenes** (`public/scenes`), cross-fading on their own in Auto, or held.
  The scene panel also pauses all ambient motion.
- **Alive, never static:** slow drift on the picture, pointer parallax, a
  wandering light, drifting motes, a live clock on the frame's edge, a gold
  thread that traces the composer while you type and runs while a generation is
  in flight, word-by-word hero entrance, hover lift on every card and button.
- **Gold is the mark's colour** (the BO owl) — it marks the brand, the current
  choice and a run in flight, nothing else.
- Type: Urbanist for the interface, Cormorant Garamond for the brand voice.

The look lives in `src/openhiggsfield/blackowl/` (`look.tsx` + `blackowl.css`),
loaded after the original stylesheet; behaviour stays in the original files.

## Features

### Generate

- **One composer for Image and Video.** A single prompt bar drives both; the
  model you pick decides image or video. `⌘/Ctrl + Enter` submits.
- **38 models in the catalog** — 8 image, 30 video: Soul 2, Soul Cinema, Seedance
  2.5 (Edit / Extend), Seedance 2.0 (Fast / Mini), Kling 3 (Turbo / Std / Pro / 4K / Motion), Wan, Flux,
  Ideogram, Recraft, LTX, MiniMax, PixVerse, Grok, Qwen and more. Searchable
  picker.
- **Per-model settings.** Aspect ratio, resolution, duration, output format,
  audio, batch size, prompt enhancement — each model declares its own allow-list
  and the studio renders exactly that. No parallel hardcoded list.
- **Media inputs by role.** Start frame, end frame, references, video and audio,
  each with the per-role cap the model declares. Files upload to Vercel Blob and
  become public URLs the generate request can carry.
- **Asset picker.** Attach from your uploads library or from any finished run in
  history — two tabs over one library, filtered to the role's kind.
- **Batch.** Up to 4 results per press. Models with a native count setting use it;
  the rest are submitted once per result, each clearing its own tile.
- **Live run lifecycle.** Skeletons open in the grid on submit, the request is
  polled every 4s until a terminal status (10-minute deadline), and each finished
  result blooms into place on its own clock.

### Gallery

- **Four scopes** — Image, Video, Assets (every finished run) and Favorites —
  as an arrow-key-navigable tab rail.
- **Masonry grid** of real runs at their true aspect ratio, newest first, with a
  gradient placeholder while media loads.
- **Per-tile actions**: reuse, favorite, delete, select.
- **Reuse restores model, settings and prompt**, so the same run can be
  re-rendered, not just re-typed.
- **Viewer.** Full-size media with prompt (copy in one click), model, resolved
  settings, timestamp, download, favorite and Recreate.
- **Selection mode.** Click a tile's checkbox to enter; shift-click extends a
  range. Bulk download (sequential, with progress and a report of any files the
  CDN refused), bulk favorite/unfavorite, bulk delete. `Esc` exits.
- **Undo.** Deletion is reversible for 6 seconds via a bar with a draining
  hairline, in the strip the composer already reserves.
- **Empty states** that hand you a starter prompt instead of a blank grid.

### State and errors

- **History persists** in IndexedDB in this browser (60 records). Favorites are
  a deliberate keep and never age out of the cap. Result URLs belong to the
  generation platform, so old history can outlive its CDN lifetime and show gaps.
- **Failed, NSFW and canceled runs** are recorded as failed tiles carrying the
  reason and a retry that restores the prompt and model.
- **Your own platform key.** Entered in a modal, stored by a server action in an
  httpOnly cookie. A missing key opens the modal — it never fails silently. The
  topbar lamp states whether a key is held and whether a run is in flight.

---

## Architecture

Each generate is one object: `{ model, prompt, media, settings }`.

- **The UI builds that object** and hands it to a server action. The action
  resolves it against the catalog and maps it to the generation API's own
  fields (`image_urls`, `aspect_ratio`, …).
- **Server actions are the only caller.** The browser never talks to the
  generation API. Submit is `POST /{model}`; status is
  `GET /requests/{id}/status`. Auth is `Authorization: Key <api_key>`.
- **The catalog is the source of truth** (`src/generation/catalog/`). A new entry
  appears in the picker, brings its own settings rail and media roles, and needs
  no studio changes.
- **Five small Zustand stores** — shared image/video prompt, shared image/video
  media, `settings[modelId]`, and a tiny `active` store. No store per model.
- **Uploads** go client-direct to Vercel Blob through `/api/blob`, which issues
  scoped tokens. `blob:` URLs are preview-only.

---

## Getting started

### Sites edition

The Sites build protects the studio, generation actions and upload endpoint with ChatGPT sign-in.
Open **Templates** beside the prompt, select **New template**, give it a name, and save.
**Use prompt** copies the text into the current image or video composer for editing before generation.
Templates are private to the signed-in account and persist in D1 across devices.
The original gallery and unsaved composer drafts still use browser storage.

For a local Sites preview, run `npm ci`, `npm run db:local`, and `npm run dev:sites`.
The dev server provides a local test identity on loopback. For production, run
`npm run build:sites` and deploy the resulting Worker and migration through Sites.
Hosted identity headers are supplied by the Sites gateway. Serve this build through
that gateway in production. The existing Next.js commands below run the standalone edition.

```bash
npm install
npm run dev         # http://localhost:3000
```

Open the studio, press **Add key**, and paste your platform key as `id:secret`.

### Environment

```bash
HF_API_BASE_URL=                      # generation API origin, server only
OPEN_HIGGSFIELD_READ_WRITE_TOKEN=     # Vercel Blob read-write token
```

### Commands

| Command | What it does |
| --- | --- |
| `pnpm dev` | Dev server on port 3000 |
| `pnpm build` | Production build |
| `pnpm start` | Serve the production build |
| `pnpm brand` | Rebuild the icons and OG card in `public/` |

---

## Layout

```
src/
  app/          /  is the full-viewport studio and the only page
                /api/blob issues upload tokens
                base.css owns the document canvas
  generation/   generate requests, server actions, API mapping, catalog, stores
  openhiggsfield/
                the studio surface: composer, gallery, viewer, model picker,
                settings, asset picker, selection bar — and openhiggsfield.css
```

---

