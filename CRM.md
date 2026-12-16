# Command Center accounting bridge

The live installation uses Ed25519 and the pinned production project. The authenticated Command Center dashboard reads the signed snapshot. The following alternative HMAC configuration is for independent installations.

Deploy the matching [Command Center change](https://github.com/jrmoyler/collective-command-center-/pull/30). Use a persistent Command Center store and enable passcode sign-in. Generate a dedicated random secret (openssl rand -hex 32) and set TURNKEY_SYNC_KEY identically on both servers. Set TURNKEY_URL in Command Center to TurnKey's HTTPS origin. Set COMMAND_CENTER_URL in TurnKey to the Command Center HTTPS origin. Keep the source and destination exclusive to a single portfolio. Isolate preview data and keys. Use synchronized server clocks.

TurnKey signs owner names, emails, property names, turnover statuses, due dates and invoice details with HMAC-SHA256. The /api/hooks/turnkey route accepts only signed snapshots within five minutes. It ignores superseded versions. Photos, access keys, addresses, internal notes and vendor credentials stay out of the push.

* Casa matches a contact by normalized email or creates a client. Existing contacts keep their authored information. One task per turnover closes at Ready.
* Each invoice creates a proposal deal. Payment marks the deal won and posts a Revenue Orbit sale identified by invoice ID. Recurring payments use distinct Stripe invoice IDs. The ledger uses the payment date in America/New_York and USD.
* Estimates, property values and uncollected invoices never count as receipts. The TurnKey offer contributes to total collections, independently of preset sales goals.
* Verify in a staging workspace using a sample paid invoice. Repeat the same sync and check for one sale, one deal and one matching contact. Verify the task closes on completion. Never replay test payments into a production ledger.

The bridge is one-way and eventually consistent. A partial sync can be replayed because writes use deterministic record IDs and a version checkpoint. Imported fields are controlled by TurnKey. Manual record deletions can be recreated. This does not process refunds, remove obsolete records or merge previously duplicated contacts. Use the same operating database across redeployments. A fresh database restarting at version zero must have its own target or undergo an explicit reconciled cutover.
