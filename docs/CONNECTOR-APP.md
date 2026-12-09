# The store's connector app ("PDP Sync")

One custom app per store organization, for products, pages and Files and nothing on themes (SP-4766 item 2, SP-4782 rule 1). The sync app's `publish` uses it to set a product's or page's template suffix and visibility; PDP Studio uses it to put images in Files. Theme writes stay with the Theme Access password, which only the sync app holds.

Sofi, 2 Dec: make it as a new app ("bikin buat connector").

## Why it is made from the store's own admin

New custom apps can only be made in the Dev Dashboard; the admin's "Develop apps" no longer creates them. The app gets its token by the client credentials grant, which works only when the app and the store are in the same Shopify organization. An app made in NAVEGaid's partner organization gets `shop_not_permitted` on the client's store. So it is made by opening the Dev Dashboard from the store's admin, which puts it in the store's organization (as "Claude Image Uploader" already is).

## Steps (a store staff account with app development permission)

1. Shopify admin of the store (Ripping: `7cmn5d-cn`, Aloriaco: `whc1m0-z6`) > Settings > Apps > Develop apps > Build apps in Dev Dashboard.
2. Create app > Start from Dev Dashboard. Name: `PDP Sync`. Create.
3. Versions > Create version:
   - App URL: leave the default (the app has no admin screen).
   - Allowed redirection URLs: empty (client credentials need none).
   - Webhooks API version: `2026-10`.
   - Scopes: `read_products`, `write_products`, `read_online_store_pages`, `write_online_store_pages`, `read_files`, `write_files`. Nothing else. No `read_themes` or `write_themes`.
   - Release.
4. Install app > that store > Install.
5. Settings > Credentials: the client ID and secret. They go into:
   - GitHub, environment `pdp-sync-live`: secrets `PDP_SYNC_CLIENT_ID_<STORE>`, `PDP_SYNC_CLIENT_SECRET_<STORE>` (`<STORE>` = the store file's name in capitals, e.g. `ALORIACO`; Ripping may keep the unsuffixed names, `docs/STUDIO.md`).
   - Locally, only in the shell of the person running `publish` or `rollback`, for that command.
   - Never into a file in a repo, a chat, a task comment, or a shell an AI agent runs.
6. Check it (read-only, prints scope names only):

   ```
   node src/cli.ts access --store <store>
   ```

   `READY: products, pages and Files, no theme access` means done. `PROBLEM: has write_themes` means the version was released with a theme scope: release a new version without it, then uninstall and reinstall the app (a version that only removes scopes is not applied otherwise).

## Choices left to Henry

- `write_products` and `write_online_store_pages` let whoever holds the secret set a product Active or publish a page, which rule 2 keeps for the publish step. If Claude sessions or PDP Studio's build step will hold this secret, give them a second app with `read_products`, `read_files`, `write_files`, and keep the write scopes for products and pages in the sync app's secret only.
- Once PDP Sync holds the Files scopes, "Claude Image Uploader" (`read_files`, `write_files`) is not needed by new work. Remove it when page-clone stops using it.
- Other stores (Softer Step, Nativia, Revella): install the same app if the store is in the same organization (Dev Dashboard > Apps > PDP Sync > Install app lists them), otherwise repeat these steps from that store's admin.
