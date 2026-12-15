# Black Owl cloud history preview

The preview branch is `codex/cloud-history-storage-management`. It starts at production version 7, commit `4b473fb`. Production publication and database migration require the owner’s approval after preview review.

## Using the preview

1. Open **Assets** in the studio. **Sync history** refreshes the account’s latest records. **Load older** uses a cursor. The visible studio also refreshes when a tab regains visibility and periodically when showing at most one page.
2. Select **Import browser history** on each device that has older runs. Confirm that the history belongs to the signed-in account. The import reports new, existing and invalid records. The browser’s original data stays in place and completed imports have an account-specific receipt.
3. Use Favorites to organize results. Use **Keep Forever** in the viewer for a managed copy when R2 is configured, or download the file and mark the local archive as complete. A provider URL may expire. **Export history and templates** downloads the account’s history, settings, favorites, archive metadata, media links and templates as JSON.
4. Open **Admin → Storage and usage** to review inventory, filter media, export metadata, download selected files or explicitly delete their managed copies. The Overview retains the monthly generation and user views. Sign-in uses the existing ChatGPT identity and email allowlist.

## Storage and costs

- **Free Mode** is the default. D1 stores metadata, settings and links. Higgsfield supplies output URLs and temporary input uploads on Sites. Vercel Blob is the legacy upload path outside the Sites build. No new Blob token or bucket is required for Free Mode.
- **Smart Mode** copies verified files into optional external R2 Standard storage after the studio observes completion. Its default retention for new copies is seven days. **Archive Mode** retains new managed copies until explicitly removed. Only the administrator can enable either mode after confirming their storage configuration.
- The optional R2 cap is 8 decimal GB and can be lowered. The UI warns at 80%, 90% and 100%. D1 reserves measured bytes atomically. Copies require a supported media type and a verifiable length up to 24 MiB. Failed or interrupted transfers can retain reservations until reconciled. The app budgets 25,000 Class A and 100,000 Class B operations monthly. These estimates cover operations the app issues or authorizes. Cloudflare account-wide usage, CDN retention and billing are external. [Cloudflare R2 pricing](https://developers.cloudflare.com/r2/pricing/)
- **Preview cleanup** lists up to 20 eligible files. **Run cleanup** removes expired, unprotected managed copies and preserves their history. The opportunistic task runs on authenticated history traffic after 03:00 WIB. It requires traffic. Provider-owned input and output files follow provider retention. Use **Reconcile pending transfers** to check uncertain writes against object metadata.
- Illustrative monthly Sites estimate with one custom domain and D1 is 50 credits before traffic and stored data. Traffic adds 15 credits per 100,000 requests and saved records add approximately 150 credits per GiB-month. The dashboard uses editable assumptions dated December 15, 2026. It reports the history JSON subtotal and treats full database size, actual traffic, account-wide allowance, Codex credits and Higgsfield charges as unavailable. [ChatGPT Sites usage and cost](https://learn.chatgpt.com/docs/sites/usage-and-cost)

To configure optional R2, use a private Standard bucket and bucket-scoped credentials. Set `STUDIO_R2_ACCOUNT_ID`, `STUDIO_R2_BUCKET` and `STUDIO_MEDIA_CDN_HOSTS` for the preview. The CDN setting accepts comma-separated, exact, trusted provider hostnames. Set `STUDIO_R2_ACCESS_KEY_ID` and `STUDIO_R2_SECRET_ACCESS_KEY` with the Sites secret store. Then use **Test R2 connection** before enabling Smart or Archive. The backend derives the S3 endpoint and signs short-lived read links. The production Sites object storage binding is disabled by default. [Cloudflare R2 presigned URLs](https://developers.cloudflare.com/r2/api/s3/presigned-urls/)

## Code and migrations

| Area | Files |
| --- | --- |
| Database | `db/schema.ts`, `drizzle/0002_unique_the_fallen.sql`, `drizzle/0003_condemned_earthquake.sql`, `drizzle/0004_familiar_carlie_cooper.sql`, Drizzle journal and snapshots |
| History and generations | `worker/cloud-history.mjs`, `worker/index.ts`, `worker/statistics.mjs`, `src/generation/actions.ts`, `src/generation/platform.ts`, `src/generation/studio-context.ts` |
| Storage and admin | `worker/managed-storage.mjs`, `worker/storage-admin.mjs`, `worker/admin.mjs`, `src/cloudflare.d.ts`, `src/app/admin/`, package manifests |
| Studio interface | `src/openhiggsfield/cloud-history.ts`, `run-records.ts`, `history.ts`, `openhiggsfield-app.tsx`, `gallery.tsx`, `viewer.tsx`, `openhiggsfield.css` under `src/openhiggsfield/` |
| Tests | `worker/admin.test.mjs` |

The migrations add history, settings, audit, managed-media and operation-budget tables. They leave prior migrations and production rows intact. Deleted history retains an identifier-only tombstone. The app retains original provider links alongside managed metadata. R2 credentials never appear in client bundles, Git, exported settings or logs.

## Validation and remaining work

- Local Worker with local D1 and two browser origins for the same synthetic account. A mocked image generation appeared in history and its Favorite appeared in the second session after reload. The storage dashboard and cleanup preview loaded at desktop and 390 px. SQLite tests cover account isolation, confirmed import and deduplication, favorite mutation, tombstones, multi-output completion, cursor pagination, race-safe storage quota, signed R2 copies, protected retention and the existing admin and statistics behavior.
- Live R2 transfers and real-device or provider-account acceptance still require credentials and an owner test. Deploying a preview to Cloudflare Sites is not exposed by the available connector. The acceptance run used the packaged Worker locally with independent data. No production history was imported by this work.
- Remaining scope includes a hosted preview, autonomous scheduled cleanup, input-media lifecycle tracking, full bucket orphan and usage reconciliation, verified billing metrics, complete bulk selection across all filtered pages, thumbnail generation, and native Sites object-storage activation. Recovery checks provider status with the browser’s connected Higgsfield key. A request accepted by the provider without returning an ID stays unconfirmed rather than being resubmitted automatically. Short-lived R2 links may need bucket CORS for bulk browser downloads.
