# Private Vercel Blob for TurnKey

Connect a dedicated **private** Blob store to the production project. Redeploy after setting BLOB_READ_WRITE_TOKEN on the server. Leave SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY unset. A partial Supabase configuration fails closed, and a fully configured Supabase project takes precedence. Never attach the same store to unrelated deployments or preview projects.

Run npm ci on Node 24 before local testing. For filesystem tests, unset all three storage variables. The Blob test uses the pinned SDK against a local mock service and exercises version conflicts and private image reads.

The application keeps one workspace snapshot at turnkey/v1/state.json and evidence under turnkey/v1/images/. Uncached private reads fetch the current version. The first save disallows overwriting. Further writes require the current ETag. Conflicts should trigger a reload before operators repeat their changes. Check the [SDK reference](https://vercel.com/docs/vercel-blob/using-blob-sdk) for conditional writes and private reads.

After deployment, create a synthetic property, attach an image, refresh in a second operator session and verify the saved evidence. Test concurrent edits and a redeploy. Confirm unauthenticated requests cannot read evidence. Plan backup and deletion policies before admitting customer data. The adapter has no automatic archival, transfer or purge. Switching to Supabase without first copying state and images opens a separate workspace. Pause writes, export the private snapshot and evidence, migrate with matching UUIDs, and verify a restore before changing backend.
