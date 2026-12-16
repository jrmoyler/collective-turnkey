# Storage for a TurnKey pilot

Use one dedicated Supabase project per independent operating company. The server holds an operator-wide state document. Do not share operator credentials or a database across unrelated operators. Authorize every image request against the caller's allowed records before calling getImage. Image IDs alone do not grant access.

## Deploy

1. In the project's SQL editor, run [001_turnkey.sql](migrations/001_turnkey.sql) as a database administrator. The migration is safe to repeat and preserves the current state. Keep the Data API enabled for the public schema. Both tables have row-level security enabled with no browser policies.
2. Set SUPABASE_URL to the project's HTTPS API origin and SUPABASE_SERVICE_ROLE_KEY to its server-only secret key or legacy service role key in Vercel. Keep both out of client bundles. Use a separate project for previews. Redeploy after changing secrets.
3. Verify anonymous and signed-in browser keys cannot read either table. Start with a non-customer record and photo, then reload, redeploy and check persistence. Save conflicting edits from two sessions and verify that the second session must reload. The browser must preserve unsaved input or indicate the need to re-enter it.
4. Enable backups and test a restore before using real footage. Define a customer-approved retention period and review image rows against the current state before deleting expired or unreferenced evidence. Include backups in the retention plan. Never log media or credentials.

Supabase holds a single versioned JSON state and separate private image rows. Each image is limited to 3,000,000 encoded characters. Check storage use regularly and migrate to object storage and per-record tables for high volume. An interrupted upload may leave unreferenced images. There is no automatic purge.

## Development

With neither Supabase setting supplied, local development uses .turnkey-data in the current directory or TURNKEY_DATA_DIR. Keep the folder outside the static web root and version control. The local store uses an exclusive lock and atomic file replacement. After a crash, stop all local processes and inspect the data directory before removing a stale write.lock directory. Production and Vercel runtimes refuse to use local disk.

Run `node --test test/store.test.js` for local persistence, conflict handling, image validation and mocked REST request tests.
