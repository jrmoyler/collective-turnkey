# Collective TurnKey

Mobile turnover operations for one operator serving multiple property owners. This repository runs independently of Collective Command Center. Each owner, vendor or payer gets a private link to one record. Never give external users the operator password.

## [Live deployment and first operator sign-in](LIVE.md)

Production uses a private D1 backend. The standalone Supabase instructions below apply to separate installations only.

## [MP4 walkthrough analysis](VISION.md)

New turnover accepts MP4 walkthroughs with automatic timed review and optional narration in production. Verify the draft before sending costs to an owner.

## Local trial

Node 24. Install locked dependencies. From the repo root run

```sh
npm ci
export TURNKEY_PASSWORD="$(openssl rand -hex 32)"
echo "$TURNKEY_PASSWORD"
npm test
npm start
```

Open http://localhost:3000 and sign in using the generated value. Store it securely. Localhost links only work on the same machine. Local development writes to .turnkey-data. Never commit that directory. Use synthetic records until production access, backups and retention have been checked.

## Deploy a separate Supabase installation

[Import collective-turnkey into Vercel](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fjrmoyler%2Fcollective-turnkey) or import the existing GitHub repository under New Project. Select Other, root directory, Node 24, no build command. The repository sets public as output and api/turnkey.js as a Node function. Use a stable production domain. A public app origin is necessary for owner links and Stripe webhooks. Keep previews isolated from live data.

1. Provision a dedicated Supabase project. Run [the migration](migrations/001_turnkey.sql) in the SQL editor. Follow [storage checks](STORAGE.md).
2. Set production variables below. Generate separate random secrets with openssl rand -hex 32. Never place secrets in frontend code or git.
3. Deploy, then confirm APP_URL matches the permanent HTTPS origin without a path or trailing slash. Redeploy after changing settings.
4. Configure [Stripe and Resend](BILLING.md) if using them. The Stripe webhook endpoint is `https://YOUR-DOMAIN/api/turnkey?action=webhook`. Enable checkout.session.completed and checkout.session.async_payment_succeeded. Start in test mode.
5. Set rate limits for login and provider routes at the edge. Check that an incognito session cannot open the workspace and that each scoped link works from a separate device. Test the complete pilot below before accepting funds.

| Server setting | Purpose |
|---|---|
| TURNKEY_PASSWORD | Required operator secret, at least 24 characters. Rotation invalidates login sessions, independently revoke shared links. |
| APP_URL | Required deployed HTTPS origin |
| SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY | Required durable database on Vercel |
| GEMINI_API_KEY, optional GEMINI_MODEL | AI draft findings. [Capture and validation](VISION.md). Manual review works offline from Gemini. |
| RESEND_API_KEY, RESEND_FROM | Optional verified outbound email. Otherwise copy private links. |
| STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET | Online payment and reconciliation. Configure both together. |
| PAYMENT_INSTRUCTIONS | Optional invoice instructions for external settlement when Stripe is disabled. No account secrets. |
| TURNKEY_SYNC_KEY | Independent bearer secret of at least 24 characters for Command Center only |

## First five-turnover pilot

1. In Billing, create the $299 pilot invoice with the customer's email. Preview the bill link. Test payment return and webhook confirmation or verify actual external receipt before recording its reference. The app tracks one-time payments only. Keep a separate record of the five included jobs.
2. Add the property, owner email, address, inventory and up to 12 approved reference frames. Register a lead vendor under Vendors. Confirm consent before processing any photos.
3. Create a turnover. Add notes, due date and up to 24 current frames. Video is sampled locally. Review coverage. Analyze with Gemini if configured or add findings manually. Inspect each frame, verify quantities and enter agreed USD prices. A blank scope asks for approval of zero work.
4. Issue the owner link and copy it or email it. Test a change request, revise the scope and send the replacement link. Confirm approval before assigning work.
5. Assign one lead vendor for the scope. Share only the vendor link. Submit completion photos. Verify against the scope, then mark ready or reassign. The owner's original approved link displays the updated report. Print to PDF from that view. Vendor access closes on readiness.
6. Record handling time, repeat visits and actual savings separately. Use the Ready count and property history to reconcile the pilot.

Links are bearer credentials. Verify recipients, avoid shared inboxes and revoke access on termination. Owner and vendor links last 14 days. Initial invoice links last 30 days. Renewing replaces the link. Revocation does not cancel an outstanding Stripe session. The operator session lasts 12 hours. Use a private browser and close tabs after work.

## Collective Command Center

Merge [Command Center PR 30](https://github.com/jrmoyler/collective-command-center-/pull/30) and deploy that app separately. Enable Command Center passcode authentication. Configure TURNKEY_URL to match APP_URL and set the same TURNKEY_SYNC_KEY on both servers. Open /?app=turnkey as an authorized member. Check counts, due dates, scope totals and deep links. This connection reads the portfolio summary only. Changes use the standalone operator session. Automatic contact, task and ledger updates use [signed snapshots](CRM.md).

## Boundaries

Single operator account, single portfolio per deployment. Customers receive record-specific links, not admin workspaces. Supports [recurring Stripe billing](SUBSCRIPTIONS.md), [automatic dispatch](DISPATCH.md) and [interactive 3D models](TWINS.md). Pricing, verification, refunds and follow-up remain operator responsibilities. A readiness label records an operator decision. It is not a safety certification. Plan a database retention review and backups. Re-enter unsaved changes after a version conflict. Use a separate deployment and database for another operating company.
