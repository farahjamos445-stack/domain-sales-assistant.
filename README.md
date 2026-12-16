# Brainixy

Arabic and English domain sales workspace at https://brainixy.com. The existing Render static site follows main and runs `node test.js`. The app uses the existing Supabase project and the locally hosted UMD build of @supabase/supabase-js 2.120.0 (see vendor/LICENSE).

## Interface

Visitors can explore the bilingual product tour before signing in. The language and color scheme persist on the device. The dashboard counts new records by their creation dates in the browser's local time over 7 or 30 days. The outreach center groups drafts, follow-ups and negotiations.

The agent recognizes Arabic and English commands locally for sector suggestions, searches, portfolio summaries and draft preparation. It uses a fixed list of sectors. Switching domains or reloading clears the conversation. Search requests include the selected portfolio row ID for authorization inside Supabase, plus sector, optional market, batch number, language and consent flags. The ID and name stay out of external research requests. Gemini ranks public results when requested. Saved leads can include this relevance text in their drafts.

The self-hosted Alexandria and Manrope fonts include their Open Font Licenses in fonts/. The globe illustration uses public domain Natural Earth geography via world-atlas.

The public domain lab and the portfolio use a local name checklist and keyword generator. A manual check queries Verisign RDAP only for the chosen .com or .net domain. A missing record does not establish availability. Sellers can download a script-free standalone sales page for an available, eligible domain with a public HTTPS purchase link. Publishing and updating the file are manual.

## Data and authentication

Email and password sign-in uses Supabase Auth. Set the Auth site URL to https://brainixy.com and allow both production origins as confirmation redirects. Public registration requires a working confirmation email provider. Default Supabase email delivery is restricted to team addresses. See [SMTP limits](https://supabase.com/docs/guides/auth/auth-smtp).

For public signup, leave email confirmation on. Verify the sending domain in Resend with its DKIM and SPF records, including the MX on its send subdomain. Preserve website and inbound mail records. Use Supabase Auth SMTP Settings with the verified sender, smtp.resend.com on port 465, username resend and a sending-only API key restricted to the domain. Keep credentials exclusively in the provider settings. Disable link tracking for authentication mail. Confirm delivery and sign-in with an authorized address outside the project team before announcing availability.

The client offers confirmation resends for existing pending signups. Its 60-second cooldown limits repeat clicks in one tab. Supabase and the email provider enforce separate service limits.

Password recovery sends the user back to the allowed site root. The PASSWORD_RECOVERY event displays the change form. The app checks the session user before updating and signs out locally on success. Verify recovery delivery separately when configuring the mail provider.

Session data lives in sessionStorage. The only client credential is the Supabase publishable key. Keep privileged credentials out of this entire repository because Render publishes its root. Existing demo records in browser storage are never uploaded. Exports contain private data.

The migrations extend the four original owner-scoped tables. They require the existing owner_access policies and were applied in filename order. Do not replay on a populated project. Run supabase/test.sql as a single transaction in an isolated SQL session to check cross-account isolation, duplicates and quotas. It rolls back all fixtures. The private quota table intentionally denies direct access.

## Domain marketing plans

The first portfolio domain keeps the free marketing slot for that account, even after archival. Additional entries can be saved. The monthly plan covers unlimited domains for USD 45 and the three-month plan for USD 100. Both retain the daily research quota and existing sender restrictions. Plan expiry preserves the portfolio, history and free domain. The database guards lead creation, drafts, research reservations, approvals and queue claims. Run supabase/plan_test.sql as a single rollback-only test.

Checkout is disabled. No payment provider or billing credentials are configured by this feature. A future trusted payment integration must bind checkout to the authenticated account, verify the provider's signed webhook, product, currency and settled amount, and reconcile renewals, refunds, chargebacks and cancellations. Only record confirmed USD periods in brainixy_private.marketing_periods, using a stable provider payment reference to prevent duplicate credits. Use UTC calendar months. Browser redirects and user metadata never grant access.

## Research and outreach

Deploy supabase/functions/prospects with JWT verification enabled and all five files together. Authenticated users may perform 12 searches per day. Only the fixed sector and optional market go to [Wikipedia](https://www.wikipedia.org/) and [GLEIF](https://www.gleif.org/). Verify each source and the company's status before saving. Domain scoring runs locally.

With `contacts: true` and explicit research consent, the agent looks up company websites using Wikidata property P856 from Wikipedia results. Payments and Fintech searches also include a small set of reviewed company pages. These entries contain public URLs only. No emails are prefilled. The agent checks up to thirty candidates per search, looking at a home page and at most one linked contact page per company. Only HTTPS on the same domain (including the www variant) is followed. The function rejects non-public DNS answers, limits response size and time, and does not accept a website URL from the client.

A public role address must match the company site and have a usable DNS MX record. The resolver receives only the hostname. The application uses Google Public DNS with Cloudflare as a fallback. The address, website and source link are saved with the lead only when selected. Unavailable pages, obfuscation, missing website records, other email domains and missing MX records can leave candidates without an address. DNS cannot confirm a particular mailbox or permission to contact it. No SMTP probes or test messages are sent.

Optional Gemini 3.1 Flash-Lite ranking requires explicit opt-in and both GEMINI_API_KEY and GEMINI_FREE_ONLY=true in Supabase Edge Function secrets. Only set these for a verified free-tier Google project with billing disabled. The flag is an operator assertion. It cannot inspect billing. Requests contain the sector, language and public candidates. No paid fallback is configured. Without those secrets or if ranking fails, the app keeps public results.

One company and normalized email per account, one initial draft and one follow-up per lead. Record contact only after it happened externally. Recorded drafts are locked. Review every draft for names, facts, permission to contact and price language.

## Approved Gmail delivery

For the verified Gmail sender, saving a new lead from either the agent or the Leads page also prepares an English draft for review. The interface can remain in Arabic. Use English for the fit sentence. The app omits Arabic sentences from English drafts and prompts the sender to personalize them. Editing a lead leaves existing draft text intact. A saved draft never queues email. Check prior external correspondence before approving each message.

Search supports batches numbered 0 through 3, each costing one of the 12 daily searches. Each batch rebuilds the source list so ordering can change. The UI removes repeat company names and email addresses across the current series. Market selection is a relevance hint for Wikipedia and the reviewed directory and a legal-address constraint on registry records. Verify the public evidence before contacting anyone.

Company searches keep up to 30 candidates per batch even if Gemini ranks only some of them. Results with published addresses appear first. The linked sender can filter by email and save new English drafts together via prepare_contact_drafts. This operation does not approve any messages. The group review requires one unchecked box per recipient and message. On confirmation, the app rechecks each selected address and queues only those that pass, individually. Run supabase/batch_test.sql as a single transaction to check duplicate handling, account access, plan restrictions and separation of drafts from approvals.

When the sender opens an individual review, the app asks the authenticated prospects function to recheck MX for a saved lead by ID. It uses the caller's Supabase token and RLS to read the address and checks the enabled sender via the list operation. The review dialog stays closed if the address changed, the DNS check failed, or no usable MX was found. The database independently matches the approved recipient and text to the saved lead and draft.

Only the verified account bound in brainixy_private.outreach_sender can approve a saved offer for the exact lead address. The binding is managed privately outside source control. Every follow-up requires its own approval. Editing the address, draft, lead status or domain status invalidates pending approvals. The owner can cancel queued offers. Other users retain manual delivery.

The owner's hourly ChatGPT task uses the connected Gmail account and Supabase connector, independently of Render. It processes up to ten approvals at a time. The private claim_outreach function accepts only the configured mailbox and rechecks eligibility. It reserves a row before Gmail is called. Only a confirmed Gmail message ID passed to finish_outreach marks the offer recorded. An ambiguous result stays locked for manual reconciliation against Gmail Sent. Never resend automatically after a timeout. Approvals expire after 48 hours. Pausing the task or disconnecting either connector stops processing. Disable the private sender binding as well when decommissioning it.

Run supabase/outreach_test.sql as a single transaction for rollback-only database tests. The test uses synthetic accounts and simulates the provider result. It does not send mail.

## Local checks

Run `node test.js` on Node 20+ for offline tests, including mocked model responses. Serve the root as static files for interface tests. Live research accepts only the production origins listed in the function.

## Hosted listings, Gmail and PayPal

Deploy the commerce Edge Function from supabase/functions with commerce/index.ts as entrypoint, commerce/gmail.mjs, commerce/paypal.mjs and prospects/contacts.mjs. Public operations are config and catalog. The PayPal webhook uses signed event verification at ?hook=paypal. The function therefore runs without gateway JWT verification and validates all account operations against Auth getUser before privileged RPC calls. Keep the service key exclusively in the Edge environment. The bx_integration RPC is accessible only to the backend. Run supabase/market_test.sql as a rollback-only test after the migration.

A publication requires a current marketing entitlement, a public HTTPS purchase URL, an available domain and the account-specific _brainixy TXT record. A URL or status edit withdraws the listing. The 30-day clock is independent of billing. No domain is published by default.

Use Google web OAuth with PKCE and the exact redirect https://brainixy.com/ and verified privacy page /privacy.html. Configure BX_GOOGLE_ID, BX_GOOGLE_SECRET, and BX_MAIL_KEY (32 random bytes encoded as base64). Losing or changing the key requires reconnecting mailboxes. Restrict the Google test audience until the restricted scope verification is complete. Reply checks run in a visible authenticated tab every 5 minutes for up to 12 previously sent offer threads at a time. Disconnect deletes the encrypted refresh token. Single-message send requires explicit review and never retries uncertain results. The existing owner's sender remains exclusively on the original approved delivery queue.

Live billing is off until BX_PAYPAL_MODE=live and BX_PAYPAL_CLIENT, BX_PAYPAL_SECRET, BX_PAYPAL_WEBHOOK, BX_PAYPAL_MONTHLY, BX_PAYPAL_QUARTERLY are set on the server. Only preconfigured USD 45/month and USD 100/3-month plans without additional fees are accepted. Subscribe the webhook to BILLING.SUBSCRIPTION lifecycle events plus PAYMENT.SALE.COMPLETED, PAYMENT.SALE.REFUNDED and PAYMENT.SALE.REVERSED. Platform access is granted by verified payments only. Reversed or refunded sales revoke that period, including partial refunds. Cancellation stops renewal without invalidating settled periods. Verify live account eligibility, plan ownership, notification delivery and refund terms before enabling. Tests are mocked and cannot certify provider setup.

The pricing lab returns a heuristic asking range or an interquartile range for user-entered comparable sales. Ahrefs reports are parsed locally, with English CSV/TSV headers. The Wikipedia checker looks for references from the English and Arabic article namespaces only.
