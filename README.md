# Brainixy

Arabic and English domain sales workspace at https://brainixy.com. The existing Render static site follows main and runs `node test.js`. The app uses the existing Supabase project and the locally hosted UMD build of @supabase/supabase-js 2.120.0 (see vendor/LICENSE).

## Interface

Visitors can explore the bilingual product tour before signing in. The language and color scheme persist on the device. The dashboard counts new records by their creation dates in the browser's local time over 7 or 30 days. The outreach center groups drafts, follow-ups and negotiations.

The agent recognizes Arabic and English commands locally for sector suggestions, searches, portfolio summaries and draft preparation. It uses a fixed list of sectors. Switching domains or reloading clears the conversation. The search function receives only the selected sector, language and consent flags. Gemini ranks public results when requested. Saved leads can include this relevance text in their drafts.

The self-hosted Alexandria and Manrope fonts include their Open Font Licenses in fonts/. The globe illustration uses public domain Natural Earth geography via world-atlas.

## Data and authentication

Email and password sign-in uses Supabase Auth. Set the Auth site URL to https://brainixy.com and allow both production origins as confirmation redirects. Public registration requires a working confirmation email provider. Default Supabase email delivery is restricted to team addresses. See [SMTP limits](https://supabase.com/docs/guides/auth/auth-smtp).

For public signup, leave email confirmation on. Verify the sending domain in Resend with its DKIM and SPF records, including the MX on its send subdomain. Preserve website and inbound mail records. Use Supabase Auth SMTP Settings with the verified sender, smtp.resend.com on port 465, username resend and a sending-only API key restricted to the domain. Keep credentials exclusively in the provider settings. Disable link tracking for authentication mail. Confirm delivery and sign-in with an authorized address outside the project team before announcing availability.

The client offers confirmation resends for existing pending signups. Its 60-second cooldown limits repeat clicks in one tab. Supabase and the email provider enforce separate service limits.

Session data lives in sessionStorage. The only client credential is the Supabase publishable key. Keep privileged credentials out of this entire repository because Render publishes its root. Existing demo records in browser storage are never uploaded. Exports contain private data.

The migrations extend the four original owner-scoped tables. They require the existing owner_access policies and were applied in filename order. Do not replay on a populated project. Run supabase/test.sql as a single transaction in an isolated SQL session to check cross-account isolation, duplicates and quotas. It rolls back all fixtures. The private quota table intentionally denies direct access.

## Research and outreach

Deploy supabase/functions/prospects with JWT verification enabled and all three files together. Authenticated users may perform 12 searches per day. Only a fixed sector goes to [Wikipedia](https://www.wikipedia.org/) and [GLEIF](https://www.gleif.org/). Verify each source and the company's status before saving. Domain scoring runs locally.

Optional Gemini 3.1 Flash-Lite ranking requires explicit opt-in and both GEMINI_API_KEY and GEMINI_FREE_ONLY=true in Supabase Edge Function secrets. Only set these for a verified free-tier Google project with billing disabled. The flag is an operator assertion. It cannot inspect billing. Requests contain the sector, language and public candidates. No paid fallback is configured. Without those secrets or if ranking fails, the app keeps public results.

One company and normalized email per account, one initial draft and one follow-up per lead. Record contact only after it happened externally. Recorded drafts are locked. Review every draft for names, facts, permission to contact and price language.

## Approved Gmail delivery

For the verified Gmail sender, saving a new lead from either the agent or the Leads page also prepares an English draft for review. The interface can remain in Arabic. Use English for the fit sentence. The app omits Arabic sentences from English drafts and prompts the sender to personalize them. Editing a lead leaves existing draft text intact. A saved draft never queues email. Check prior external correspondence before approving each message.

Only the verified account bound in brainixy_private.outreach_sender can approve a saved offer for the exact lead address. The binding is managed privately outside source control. Every follow-up requires its own approval. Editing the address, draft, lead status or domain status invalidates pending approvals. The owner can cancel queued offers. Other users retain manual delivery.

The owner's hourly ChatGPT task uses the connected Gmail account and Supabase connector, independently of Render. It processes up to ten approvals at a time. The private claim_outreach function accepts only the configured mailbox and rechecks eligibility. It reserves a row before Gmail is called. Only a confirmed Gmail message ID passed to finish_outreach marks the offer recorded. An ambiguous result stays locked for manual reconciliation against Gmail Sent. Never resend automatically after a timeout. Approvals expire after 48 hours. Pausing the task or disconnecting either connector stops processing. Disable the private sender binding as well when decommissioning it.

Run supabase/outreach_test.sql as a single transaction for rollback-only database tests. The test uses synthetic accounts and simulates the provider result. It does not send mail.

## Local checks

Run `node test.js` on Node 20+ for offline tests, including mocked model responses. Serve the root as static files for interface tests. Live research accepts only the production origins listed in the function.
