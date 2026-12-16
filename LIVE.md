# Collective TurnKey production

[Open TurnKey](https://collective-turnkey.vercel.app/) · [Explore a sample apartment](https://collective-turnkey.vercel.app/#tour) · [Command Center](https://collective-command-center-teal.vercel.app/?app=turnkey)

## Claim your operator workspace

In the private Cloudflare D1 console for the collective-turnkey database, run the query below. It only returns a code before account setup. Keep this code confidential.

```sql
SELECT code FROM access WHERE id = 1;
```

At the production homepage expand First operator sign-in, enter your code and choose a unique password of 12 or more characters in Workspace password. Save the password in your password manager. Submit once. The first successful claim erases the code and saves only a salted password hash. Future sign-ins require the password. Operator sessions last 12 hours.

## Runtime

Vercel serves the mobile app. At the production hostname only, the Node endpoint forwards requests to the turnkey-api Cloudflare Worker when no local TURNKEY_PASSWORD is set. DO NOT set TURNKEY_PASSWORD on this Vercel project. That selects the independent deployment path and a different database. The Worker holds session and signing secrets. The private D1 binding DB holds the operator record, versioned portfolio and images. This is a small pilot installation with a 1.9 MB portfolio document limit excluding photos. Monitor size, review customer consent and retention, and export backups before onboarding. No automatic deletion policy.

Use npm ci, npm test and npm run test:worker to check before deployment. The worker smoke test uses disposable local D1. The Vercel Git integration and Cloudflare Worker have separate deployments. Run node worker/build.mjs to generate worker/dist/index.js. Deploy that module as turnkey-api using nodejs_compat, compatibility date 2026-04-01, existing DB and AI bindings, preserved secrets and APP_URL, COMMAND_CENTER_URL and NODE_ENV. Apply worker/schema.sql before first use. Never replace the signing secret without updating the production receiver public key. Do not put customer data or keys in GitHub.

## Connect external services

Add server-side secrets in Cloudflare Workers & Pages → turnkey-api → Settings → Variables and Secrets. Save and deploy. Keep test and live credentials and records separate.

- Stripe requires STRIPE_SECRET_KEY plus two separate signed webhook secrets. Register https://collective-turnkey.vercel.app/api/turnkey?action=subwebhook with STRIPE_SUB_WEBHOOK_SECRET for the [subscription events](SUBSCRIPTIONS.md) and https://collective-turnkey.vercel.app/api/turnkey?action=webhook with STRIPE_WEBHOOK_SECRET for the [one-time events](BILLING.md). Until configured, keep invitations internal and record only confirmed external receipts.
- MP4 inspection uses the Worker AI binding. For separate photo-only AI draft inspections add GEMINI_API_KEY and select a supported GEMINI_MODEL. See [vision checks](VISION.md). Otherwise add findings manually.
- Email is optional. Add RESEND_API_KEY and RESEND_FROM for a verified sending domain. Without email, give the vendor the private inbox link once after saving enrollment. Have them refresh the inbox for new jobs. Expiration and limits are described in [dispatch](DISPATCH.md).

## Check work

Use Properties → 3D twin. Enter measured dimensions in feet, name rooms consistently with findings and check each level. [Model details](TWINS.md). The sample is illustrative. No real building is preloaded.

The Worker signs a minimal snapshot for the passcode-protected production Command Center. Each save attempts sync. Scheduled retries and the manual retry button cover missed writes. Query sync_log in D1. Row 1 holds the last scheduled acknowledgement version and time. Row 2 holds the HTTP status and date of the last scheduled failure, with 0 for a transport or signing failure. Compare times to distinguish recovered errors. [Ledger details](CRM.md).
