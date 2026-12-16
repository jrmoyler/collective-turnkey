# Billing and delivery

Use server-only environment variables. Keep preview deployments in test mode with separate storage and secrets.

| Name | Value |
|---|---|
| STRIPE_SECRET_KEY | Stripe secret key for one-time USD card checkouts |
| STRIPE_WEBHOOK_SECRET | Signing secret for the Stripe endpoint connected to this deployment |
| RESEND_API_KEY | Resend sending key |
| RESEND_FROM | Sender address on your verified domain |

## Pilot acceptance test

1. Use Stripe test mode. Configure the webhook URL from the deployment guide for checkout.session.completed and checkout.session.async_payment_succeeded. Use that exact endpoint's signing secret.
2. Create a pilot invoice for 299 USD to a mailbox you control. Confirm that the hosted Checkout page shows the expected description and amount. Cancel and confirm the invoice remains unpaid.
3. Pay with a [Stripe test card](https://docs.stripe.com/testing) and verify paid status in both systems. Repeat with another invoice and close the browser before redirection to test webhook reconciliation. Resend the event from Stripe to confirm duplicate delivery is harmless.
4. Test delivery to your own mailbox. Confirm receipt and check the Resend delivery log. API acceptance alone does not prove delivery.
5. Before live use, switch to a production database, live key and live webhook secret. Confirm the public HTTPS origin and check that invoices belong to the correct customers. Never collect card numbers in TurnKey.

## Operating limits

Each invoice is a single charge. No subscriptions, automatic tax calculation, refunds or disputes are managed by this module. Reconcile payments against Stripe and handle exceptions in the Stripe dashboard. Treat checkout links as confidential. Use immutable invoice IDs and amounts. Persist the generated URL and reuse it while active. Check Stripe before replacing an expired link so a customer does not pay twice.

The server must derive the return origin from trusted configuration. A redirect by itself never proves payment. The webhook handler must use untouched request bytes and the Stripe-Signature header. The webhookSession helper checks authenticity and returns the invoice reference and session ID. Call verify against the stored invoice and Stripe before recording payment once. Retry transient errors without changing the invoice.

[Stripe Checkout](https://docs.stripe.com/api/checkout/sessions/create) · [Webhook signatures](https://docs.stripe.com/webhooks/signature) · [Resend](https://resend.com/docs/api-reference/emails/send-email)
