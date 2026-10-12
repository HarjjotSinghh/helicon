# ROTATE delta: HEL to HEL-CMO, 12 Oct 2026 (6:30 PM IST)

Read /Users/harjjotsinghh/Documents/Projects/helicon/handover/ROTATE-HEL-2026-10-12.md first. This file covers only what changed after it. Local-only branch `handover-local`; never push it.

## 1. Threads
- COS: mcp:26708dfc-e479-4ebe-99e5-b4ebb3a322d5. The old 7cf0c3b5 thread is retired. COS rotates, so check /Users/harjjotsinghh/Documents/Projects/helicon/handover/brief.md (Threads section at the top) for the newest ID.
- Outgoing HEL thread (this one): mcp:dba49ead-e4b4-4ee6-ba67-42f91c1703d3. Memory note: /Users/harjjotsinghh/.claude-swap-backup/sessions/2-harjot_whiskeylibrary.com/projects/-Users-harjjotsinghh-Documents-Projects-helicon/memory/cos-thread.md. Update both to HEL-CMO's thread ID.

## 2. Done since the last handover
1. Install-target plan written and sent to COS: /Users/harjjotsinghh/Documents/Projects/helicon/marketing/plans/install-target-plan-2026-10-12.md. Fresh PostHog numbers: weekly actives 196, 142, 129, and the week of 11 Oct was at 37 on 12 Oct. Daily actives were flat at 26-29 while downloaders tripled, so activation is the bigger leak.
2. r2: recreated both daily scheduled tasks on this thread, then deleted the old ones (section 4).
3. DevHunt X post: https://publisher.harjot.co/post/post_fSJcUdl-I-jNbVRT (HARJOT, X, Tue 13 Oct, 9:00 AM IST). COS says it is approved. The link is in the body because the Publisher allows first_comment only on by-hand posts. HQ tmv3cvs5necns is in waiting with the link; close it once the post is live and has a URL.
4. HQ sync for 12 Oct, partly done:
   - t040 Peerlist launch: closed. Links: maker comment, 9:14 AM IST (https://publisher.harjot.co/post/post_pMxK6_-M7ilTRR1K); Scroll post, 2:16 PM IST (https://peerlist.io/scroll/post/ACTHOK8LDDLJ7BLQK3876KAE6APJQ6, https://publisher.harjot.co/post/post_SvJrrA_9C7RKRZeY).
   - tmv3v3rbe9ln5 closed. t039 Hacktoberfest receipts: skipped on 12 Oct and needs a new date.
   - New cards, all in waiting: tmv58v10c2qnh (Muse PR Short lwVUf69ldsM, 12 Oct, 7:30 PM), tmv58v1ymdvu9 (hc-01 LM3-Ga_XAfQ, 12 Oct, 10:00 PM, HEL-REVOICE's), tmv58v2zt44kt (usage Short 5T5UJpVKNsI, 13 Oct, 7:30 PM).
   - Social pilot d01 for 13 Oct: each card's notes carry its Publisher ID and time. X (10:00 PM) and Instagram (1:00 PM) are marked approved. LinkedIn stays drafted because HQ needs a LinkedIn account URL (`social setup linkedin done --value <URL>`) and I don't know it. Peerlist stays drafted because it is still pending in the Publisher.

## 3. HQ sync: what is left (task from COS, 12 Oct)
1. After 7:30 PM IST: check that https://youtu.be/lwVUf69ldsM is public (`curl` YouTube oembed returns 200; it was 403 while scheduled). Add the live URL and posted time to tmv58v10c2qnh, plus the IG Reel URL (publisher ext_8gJ_AacdzdGXsiWP) once Harjot shares it. Then close the card.
2. After 10:00 PM IST: do the same for hc-01 (https://youtu.be/LM3-Ga_XAfQ, IG ext_P46DAgM3dPZ7p541) on tmv58v1ymdvu9. HEL-REVOICE's 10:07 PM task pins the comment; read /Users/harjjotsinghh/Documents/Projects/helicon/handover/ROTATE-HEL-REVOICE-2026-10-12.md for status instead of asking that lane.
3. Re-run the Publisher check: `node marketing/social-visuals/tools/publisher.mjs list_queue '{"from":"2026-10-11T18:30:00Z","to":"2026-10-12T18:30:00Z"}'` (the plain list_queue hides past posts).
4. Send COS the final report (at most 5 lines). So far: posted 4 (Peerlist maker comment, Peerlist Scroll post, Peerlist project launch, plus the 4:30 PM IG Brio post on HARJOT, which I left off the Helicon HQ); scheduled 2 (the 7:30 PM and 10:00 PM Shorts); failed 0. Mismatches: Hacktoberfest skipped, LinkedIn URL missing in HQ, IG Reel URLs owed by Harjot, 13 Oct Peerlist still pending.

## 4. Scheduled tasks (bound to this thread; HEL-CMO recreates them, then deletes these)
Project b5b291bc-350f-4133-b1ae-41b5cbd9ec86. To copy each prompt exactly, run `list_scheduled_tasks` for that project and copy the `prompt` field as is. The summaries below don't replace it.
- scheduled-task:command:mcp:9353b1d5-89e8-46bd-a540-388ba0613b94:schedule-task:hel-recreate-pitches-v3-2026-10-12
  - Title: "Daily creator pitches: 15 Gmail drafts + follow-ups". Schedule `{"type":"fixed_time","timeOfDay":"09:00"}`, every day. Next run Tue 13 Oct, 9:00 AM IST.
  - Prompt summary: 15 new personalized pitches saved as Gmail drafts (never sent) plus due follow-ups. It reads marketing/outreach/pitch-rules.md, sent-log.md and contacts-*.json, has a once-per-day guard, handles bounces and replies, and saves contacts-<date>.json. Proof numbers come from gh. The sign-off link has UTM tags. marketing/ is not committed. The final message ends "Next action: open Gmail Drafts and send all of today's drafts...".
- scheduled-task:command:mcp:9353b1d5-89e8-46bd-a540-388ba0613b94:schedule-task:hel-recreate-oss-v2-2026-10-12
  - Title: "Daily Claude for Open Source status check (5-10 min)". Schedule `{"type":"fixed_time","timeOfDay":"09:30"}`, every day. Next run Tue 13 Oct, 9:30 AM IST.
  - Prompt summary: reads marketing/oss-program/status.md. Counts merged and open public PRs to other people's repos plus Helicon stars via gh. On Mondays it runs a WebSearch for eligibility changes. It appends a log row and comments on HQ tmv3fzw07bhtb. It drafts application-draft.md if within reach. The final message is one line.

## 5. Open asks
On Harjot (via COS):
1. Install plan: go or no-go; Show HN Tue 13 or Wed 14; OK to draft the four warm asks (AI Made Tools, Alex Cloudstar, aminamos, orkuhh).
2. Still open from the last handover: fix "Muse" in the 13 Oct Peerlist image and move the 13/14 Oct Peerlist posts to 9:30 AM IST; SignPath notice (add or skip); Softonic waits for signing; approvals on the Publisher desk (13 Oct sign-in posts are now approved); visuals v2 look; smaller items.
3. LinkedIn profile URL for HQ social setup.
4. A new date for the Hacktoberfest receipts post (t039).

## 6. Next steps for HEL-CMO
1. Recreate the two tasks bound to HEL-CMO, check they are enabled, delete the IDs above, and tell COS.
2. Finish section 3 after 10:00 PM.
3. Tue 13: DevHunt post goes out at 9:00 AM; social pilot day 1; pace checkpoint t041 (at least 28 downloaders for 11-13 Oct means on pace; under 20 means cut the low-yield items).
4. Act on the install-plan answers. Then Product Hunt Fri 16, weekly review Sun 18.

## 7. Gotchas found today
- zsh: `H="node hq/hq.mjs"; $H ...` fails (no word splitting); use a function `H(){ node hq/hq.mjs "$@"; }`.
- Publisher X limit is 280 weighted characters, and a link in the body warns about the X billing cost. The HEL publisher client allows only HARJOT/x, linkedin and instagram, with lane "HEL".
- HQ `social` has no day 0; the pilot starts 13 Oct. Today's posts go on Kanban cards.
- No background jobs are running from this lane (the 7:30 PM wake-up timer was stopped).

## Appendix A: full prompt, 9:00 AM pitches task (verbatim)
````
Daily Helicon creator outreach (repo: /Users/harjjotsinghh/Documents/Projects/helicon). Goal: exactly 15 NEW personalized cold-email pitches saved as Gmail DRAFTS for Harjot to send himself, plus any follow-ups that are due. Never send email yourself.

0. Once-per-day guard: if marketing/outreach/contacts-<today's date YYYY-MM-DD, IST>.json already exists, or sent-log.md already has rows drafted today, another run already did today's 15. Then skip steps 5, 6 and 9 (no new pitches) and only do steps 3, 4, 8 and 10, and say so in the final message.

1. Read marketing/outreach/pitch-rules.md (the formula: 5-8 sentences, lead with who you are, one specific hook from their content, 1-2 sentences on how it helps, one honest proof, ask on its own line, no flattery, no em dashes, "unofficial and not affiliated with Meta"). Link rule: no bare long URLs. Sign off "Harjot" then the text "helicon.sh" hyperlinked to https://helicon.sh/?utm_source=<platform>&utm_medium=email (two UTM params max).

2. Read every marketing/outreach/contacts-*.json and marketing/outreach/sent-log.md so you never pitch anyone twice. Also search Gmail (sent + drafts) for the address before drafting. Exclusions: anyone in marketing/x-queue/*.md, @apoorvdarshan, Taylor Arndt, @PawelHuryn, Meta employees, competing Muse Code GUI makers.

3. Bounces: search Gmail `from:mailer-daemon newer_than:3d` (and `from:postmaster`). For each bounced address in sent-log.md, set Status to "bounced (<short reason>)" and FU cells to "-". Never follow up or retry a bounced address. If the same person has a different public email shown on their own site/channel, you may pitch that address as a new row (note "replaces bounced <old>"). Report bounces in the final message.

4. Replies: search Gmail for replies from every address in sent-log.md. For each reply, set its Status to "replied" (no more follow-ups to them) and list it at the top of your final message with a one-line summary and a suggested reply. Draft the reply as a Gmail draft in the same thread (replyToMessageId) when the answer is clear: we never pay for coverage (politely decline paid offers, keep editorial/organic options open), send requested links (repo https://github.com/HarjjotSinghh/helicon, install https://helicon.sh/install, changelog https://helicon.sh/changelog, releases), and answer factual questions honestly (Helicon is built with heavy help from AI coding agents; say so if asked).

5. Research 15 new people who publish a PUBLIC email themselves (site, channel description, GitHub profile, newsletter contact page, Linktree): YouTubers, Instagram/TikTok/Shorts dev creators, X/LinkedIn dev creators, AI/dev-tool newsletters, podcasts, dev bloggers, ex-influencers now writing about AI coding. Prefer people who covered Muse Code / Muse Spark or AI coding agent CLIs recently, then Claude Code / Codex / Cursor coverage. Prefer named personal or creator inboxes over generic company aliases (partners@, info@) on affiliate/review sites, which bounce more. Skip creators whose public pages say they only do paid/sponsored work. Never guess emails or use email-finder tools; record the URL where the email is shown. Use WebSearch and ctx_fetch_and_index (curl/wget/WebFetch are blocked). If you cannot reach 15 with fit >= 3, fill with fit-2 people and say so.

6. Save them to marketing/outreach/contacts-<YYYY-MM-DD>.json (fields: name, platform, handle_or_channel, audience, email, email_source_url, content_title, content_url, hook_detail, fit, ask).

7. Get current proof numbers with `gh repo view HarjjotSinghh/helicon --json stargazerCount` and `gh api repos/HarjjotSinghh/helicon/contributors --paginate -q '.[] | select(.type=="User") | .login'` (count HUMAN contributors only; exclude bots like imgbot[bot] and posthog[bot]). Never inflate (do not quote release download counts). Verify every factual claim in a pitch against the source before drafting.

8. Before drafting: any sent-log.md row still "drafted" whose address appears in Gmail Sent gets Status "sent", Sent date, and FU dates (+3, +7, +14 days).

9. Create one Gmail draft per person (claude.ai Gmail connector create_draft). Pass both `body` (plain text, ending "Harjot\nhelicon.sh") and `htmlBody` (<p> paragraphs, sign-off "Harjot<br><a href=\"https://helicon.sh/?utm_source=<platform>&utm_medium=email\">helicon.sh</a>"). Subject short and casual. Append each to the sent-log.md table with Status "drafted" and empty date columns.

10. Follow-ups: in sent-log.md, any row with Status "sent" whose FU1/FU2/FU3 date is today or earlier and not yet done (and no reply or bounce in Gmail) gets a follow-up draft: 2-3 sentences, plain and friendly, new angle or one new fact, same ask, as a reply in the original thread (use the sent message's id for replyToMessageId). Mark that FU cell "drafted <date>".

11. Do not commit anything under marketing/ to git. Final message to Harjot (ADHD format, short): replies and bounces (if any), number of new drafts + follow-ups, a 1-line list (name | why them), and "Next action: open Gmail Drafts and send all of today's drafts (not the older ones), then say sent."
````

## Appendix B: full prompt, 9:30 AM OSS check (verbatim)
````
Daily 5-10 minute check: Claude for Open Source eligibility (repo /Users/harjjotsinghh/Documents/Projects/helicon). Keep it short; no subagents needed.

1. Read marketing/oss-program/status.md (thresholds + daily log).
2. Get today's numbers:
   - Merged public PRs into repos Harjot doesn't own, last 12 months (excluding his own repos and the private Whiskey-Libary work org): `gh api -X GET search/issues -f q='author:HarjjotSinghh is:pr is:merged is:public -user:HarjjotSinghh -org:Whiskey-Libary merged:>=<date 12 months ago>' -q .total_count`
   - Open public PRs: same query with is:open and no merged filter.
   - Helicon stars: `gh api repos/HarjjotSinghh/helicon -q .stargazers_count`
3. Once a week (Mondays) or if the log's last check is older than 7 days: WebSearch "Claude for Open Source eligibility" and compare with the thresholds in the file (official pages: claude.com/open-source-max, claude.com/contact-sales/claude-for-oss). Note any change.
4. Append one row to the daily log table. Update the HQ item: `node marketing/hq/hq.mjs comment tmv3fzw07bhtb "<date>: merged <n>/100, stars <n>/5000, <change or no change>"`.
5. If any path is within reach (e.g. 80+ merged public PRs, 4,000+ stars) or the criteria loosened, say "Ready to apply" and draft the application answers to marketing/oss-program/application-draft.md (never submit; Harjot applies himself).
Do not commit marketing/. Final message: one line, e.g. "OSS check: merged 6/100, stars 78/5,000, no change. Not yet."
````
