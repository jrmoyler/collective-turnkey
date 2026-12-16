# Automatic assignment

Dispatch starts disabled. Configure APP_URL. For optional email alerts set RESEND_API_KEY and RESEND_FROM. Without email the vendor receives assignments in a private inbox. Share the inbox link personally after enrollment. Each save rotates it and it expires after 30 days. Removing enrollment disables the inbox. Revoke individual job links separately. Use a verified sender and operator-controlled test mailbox before enrolling vendors.

1. In Vendors, enter trades separated by commas. Get the vendor's agreement to receive automatic assignments and record that consent under enrollment. Choose a simultaneous job limit and save.
2. Set a maximum approved scope total, select Automatic, check the authorization box and save. The ceiling applies to the whole turnover, not individual items.
3. Submit an inspection scope with exactly matching trade labels. Approve via the owner's private link. Only this transition triggers matching. Existing unassigned scopes stay manual.
4. Check the turnover activity, delivery log and Resend delivery status. A vendor can submit proof with the existing private link. Verify the work manually.

Matching ignores case and repeated whitespace. One enrolled lead vendor must cover all trades. The vendor with the fewest open assignments wins, with a stable ID tie-break. Manual and automatic jobs in Assigned and Review proof count toward capacity. Empty scopes, missing inbox and email access, no capacity, uncovered trades and out-of-policy scopes never dispatch automatically. The operator is responsible for validating qualifications, availability, travel distance, consent, pricing and completion. The system does not infer these from a trade label.

## Retry behavior

The assignment and notification are saved together before contacting Resend. The worker claims each due item with a versioned write and uses a stable provider idempotency key. A failed send becomes eligible again after 1, 2, 4 and 8 minutes. A worker run processes up to four sends. Schedule authenticated worker runs regularly to drain retries. Retry now in Vendors advances a pending job manually. After five attempts or 23 hours, review manually. Confirm delivery before sending a separate manual notification.

Disabling automatic assignment stops new matches and suppresses pending sends while disabled. It does not withdraw a message already sent or revoke existing links. To withdraw an assignment, revoke the vendor link on the turnover and contact the vendor separately. Pending items with invalidated links or mismatched assignments stop without delivery. Accepted refers only to provider acceptance, not mailbox receipt or contractor acknowledgment.
