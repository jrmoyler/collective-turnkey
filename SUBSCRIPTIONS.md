# Monthly subscriptions

Use Billing → Monthly service to create a 14-day customer invitation. Starter includes 10 reviews for $299, Growth 30 for $749 and Portfolio 75 for $1,499 per month. USD amounts and monthly cadence are set server-side. Review counts are contractual allowances. Track completions manually. No automated overage charges, plan changes, tax calculation or refund handling.

## Connect Stripe

1. Use an isolated test deployment with STRIPE_SECRET_KEY in test mode. Keep APP_URL set to the stable HTTPS deployment origin.
2. Register a **separate** Stripe snapshot webhook endpoint at `https://YOUR-DOMAIN/api/turnkey?action=subwebhook`. Subscribe to customer.subscription.created, customer.subscription.updated, customer.subscription.deleted, invoice.paid and invoice.payment_failed. Use that endpoint's signing secret for STRIPE_SUB_WEBHOOK_SECRET. One-time payments use a different webhook and secret.
3. Redeploy. Invite a test mailbox. Copy the complete link, including its fragment, or email through Resend. Confirm the invitation only shows the intended plan. Complete Checkout with Stripe test credentials. Open the operator dashboard after webhook processing and confirm one active subscription and one paid invoice. Replaying an event must leave a single invoice for that Stripe invoice ID.
4. Validate a renewal, failed payment and cancellation in Stripe test mode. The operator can schedule cancellation at the end of the billing period or resume before then. Confirm customer requests independently. Review invoices and payment retries in Stripe. Refresh fetches the current subscription state only. Redeliver missed invoice events from Stripe for ledger recovery.
5. Switch to a separate live database and live secrets only after testing. Be sure the production endpoint accepts unauthenticated POST traffic with the Stripe signature. No subscription is created by issuing an invitation alone.

Customer links grant access to the checkout invitation only. Never share operator credentials. Revoke unused invitations to expire open Stripe sessions. Changing an invitation token cannot recall a link already copied and sessions may remain usable until expiration. Retain a separate customer agreement and operational record.

[Stripe subscription events](https://docs.stripe.com/billing/subscriptions/webhooks) · [Checkout Sessions](https://docs.stripe.com/api/checkout/sessions/create)
