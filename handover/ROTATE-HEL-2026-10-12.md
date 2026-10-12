# ROTATE: HEL (Helicon marketing/main lane), 12 Oct 2026

## 1. Lane and goal
- Tag HEL. Product: Helicon, a free MIT desktop app (Windows/macOS/Linux) and VS Code extension for Muse Code. Unofficial, not affiliated with Meta.
- Repo: /Users/harjjotsinghh/Documents/Projects/helicon, branch `prod`. Site helicon.sh (landing/ on Vercel).
- Lane: Helicon growth and marketing, plus small site and product fixes and releases. It coordinates with COS (thread 7cf0c3b5-9b9b-4a44-b8bf-2d760db4eb5f), PUB (mcp:a119617c-8d41-4397-8dd7-4f924570b39c), HEL-INTRO (mcp:135ebcfb-f1ff-4636-9dc8-231cdad012da), HEL-REVOICE (mcp:9d59ca69-1aee-406f-b178-037cfe7ae3b2) and SEO (mcp:0ea7ffc3-cb18-4535-81c8-753737c5f9d0, on hold).
- Goal (decision 010, /Users/harjjotsinghh/Documents/Projects/helicon/marketing/decisions/010-weekly-actives-targets.md): 150 weekly active installs by 18 Oct, 250 by the week of 1 Nov. Last full week: 129.
- Subagents: T3 `delegate_task`, providerInstanceId `claudeAgent` (Claude Work). Opus for heavy work, Sonnet for QA and browser work.

## 2. State right now
Done 11-12 Oct (details in /Users/harjjotsinghh/Documents/Projects/helicon/handover/NEXT.md):
- PRs #122-#128 merged, release v0.21.7. #128 = footer badges in the brand column (live).
- Peerlist launch 12 Oct. Scroll post approved; maker comment published.
- awesome-agents #831 clarification comment posted (PR left closed).
- 15 pitches and 12 FU1s sent 12 Oct (14 delivered, NullsCode bounced).
- Softonic rejection researched (wait for signing).
- Bing Webmaster and GSC both verified for helicon.sh.
- YouTube Short thumbnails v2 uploaded: Muse PR lwVUf69ldsM (12 Oct, 7:30 PM IST) and usage 5T5UJpVKNsI (13 Oct, 7:30 PM IST). All 6 v2 pairs pass QA.
- Re-rendered the ↗-glyph posts with the SVG arrow (pending Harjot's approval).

Running and must survive the switch (COS: rebind both to the successor thread; both are currently bound to mcp:2d5dc841-32db-46c2-a99e-9f8c480b5f8d):
- 9:00 AM IST daily: scheduled-task:command:mcp:ce85a80b-390e-4cc0-bfb3-367172eed13a:schedule-task:helicon-daily-creator-pitches-v2 (15 Gmail drafts + due follow-ups; reads marketing/outreach/pitch-rules.md). Next run 13 Oct, 9:00 AM IST. FU1 for the 12 Oct batch is due 15 Oct.
- 9:30 AM IST daily: scheduled-task:command:mcp:eb4afd08-5eee-40ef-b4ce-6e0120b7de80:schedule-task:helicon-oss-program-daily-check-v1 (Claude for Open Source check). Next run 13 Oct, 9:30 AM IST.

Stopped or closed: no delegated tasks running, no browsers open (Helicon profile free), no dev servers or watchers from this lane. The held-open browser (hold-open.mjs) is not running.

Half-finished: none. The waiting items are in section 3.

## 3. Open asks
On Harjot:
1. "fix muse": re-render the 13 Oct Peerlist image (it says "Muse"; should be "Muse Code") and switch the 13 Oct (post_5RnEYFukZWaVWU63) and 14 Oct (post_dGkvgBM68s39m4Rs) Peerlist posts to "9:30 AM IST". Both are pending approval, so editing costs nothing.
2. SignPath: "add notice" or "skip". Add a one-line code-signing policy notice to helicon.sh/download (SignPath terms require it; may unblock approval). Small landing PR with a local preview first.
3. Softonic: WAIT. Resubmit only after Windows signing exists (SignPath, fallback Certum cert by 25 Oct). Then report false positives to Sophos and DeepInstinct. Report: /Users/harjjotsinghh/Documents/Projects/helicon/marketing/directories/softonic-rejection-2026-10-12.md
4. Approve on the Publisher desk:
   - 13 Oct sign-in posts: LinkedIn post_UWhW_GC1YDvfWxSS, IG post_9kPb1KSui1YhkZri, X post_-NeT_yWGJYBdP8XO
   - Re-rendered posts: 13 Oct Peerlist post_5RnEYFukZWaVWU63, 14 Oct X post_4eq0J8LMhf2m4ERX, LinkedIn post_vmUtMvsvy0A0v4C_, IG post_rsxgv0vgGkEkSYXR, Peerlist post_dGkvgBM68s39m4Rs
5. Visuals v2 look (/Users/harjjotsinghh/Documents/Projects/helicon/marketing/social-visuals/out/v2-approval/): approve? Drop the watermark? Applies from 15 Oct via `"skin": 2`.
6. Re-render the v2 approval renders' ↗ arrow only if v2 is approved.
7. Smaller: AI Agents Listing badge dark-mode ring ("go"); 16px sideways scroll at 390px (hero carousel buttons); NullsCode Telegram comment (recommended: drop).
On COS: rebind the two scheduled tasks (section 2).
On others: SEO lane on hold. It has Helicon seed keywords and GSC status; the monthly audit list arrives in the HEL thread.

## 4. Next steps
1. SEO lane is on hold (Harjot). First task: a plan to reach Helicon's install targets (150 by 18 Oct). Cover the channels, 10 named communities or people, and a daily volume, sent to COS for Harjot's go before any outreach goes out. Inputs: /Users/harjjotsinghh/Documents/Projects/helicon/marketing/weekly-plan/2026-10-11.md, /Users/harjjotsinghh/Documents/Projects/helicon/marketing/sprint/activation-check-2026-10-11.md, `node /Users/harjjotsinghh/Documents/Projects/helicon/marketing/dashboard/fetch.mjs` (run with a 90 s background kill; no `timeout` binary), the posthog-cache.json `referrer_downloads` table.
2. Act on Harjot's answers to the open asks in section 3.
3. Tue 13 Oct: DevHunt launch day (share on X); social pilot day 1; pace checkpoint t041 (weekly plan section 6).
4. Tue/Wed: Show HN. Harjot writes every word; agents give facts, links and timing only.
5. Fri 16 Oct: Product Hunt (/Users/harjjotsinghh/Documents/Projects/helicon/marketing/product-hunt/READINESS-2026-10-11.md).
6. Keep T+1/T+2 social posts finished and scheduled (/Users/harjjotsinghh/Documents/Projects/helicon/handover/brief.md).
7. Sun 18 Oct: weekly-actives review, plus the AlternativeTo and directory check (weekly plan section 7). 25 Oct: SignPath follow-up / Certum decision.

## 5. Key files and paths
- Standing rules and accounts: /Users/harjjotsinghh/Documents/Projects/helicon/handover/brief.md
- Day log: /Users/harjjotsinghh/Documents/Projects/helicon/handover/NEXT.md, plus /Users/harjjotsinghh/Documents/Projects/helicon/handover/NEXT-ab-thumbs.md, NEXT-peerlist-voice.md, NEXT-revoice-v3.md, NEXT-social-visuals.md (same folder)
- Outreach: /Users/harjjotsinghh/Documents/Projects/helicon/marketing/outreach/ (sent-log.md, pitch-rules.md, contacts-*.json)
- Directories: /Users/harjjotsinghh/Documents/Projects/helicon/marketing/directories-progress.md, directories-50.md, badges/README.md (same folder)
- Dashboard: /Users/harjjotsinghh/Documents/Projects/helicon/marketing/dashboard/ (fetch.mjs, queries.mjs, .env = PostHog key, project 611283)
- HQ: `node /Users/harjjotsinghh/Documents/Projects/helicon/marketing/hq/hq.mjs` (list, add, move, comment, social ...); brand data in marketing/hq/src/brand.js
- Social visuals: /Users/harjjotsinghh/Documents/Projects/helicon/marketing/social-visuals/ (render.mjs, templates/, posts/, out/, copy/publisher-ids.json)
- YouTube thumbnail tool: /Users/harjjotsinghh/Documents/Projects/helicon/marketing/videos/ab-tools/make_ab_thumbs.py; AB-TEST.md in each marketing/videos/<short>/revoice-v3/
- OSS program: /Users/harjjotsinghh/Documents/Projects/helicon/marketing/oss-program/status.md
- Browser helpers: /Users/harjjotsinghh/tools/helicon-browser/hold-open.mjs and cdp.mjs
- Local agent file: /Users/harjjotsinghh/Documents/Projects/helicon/AGENTS.md (+ CLAUDE.md; excluded via .git/info/exclude)

## 6. Standing rules for this lane
- Full list in brief.md; memory in /Users/harjjotsinghh/.claude-swap-backup/sessions/2-harjot_whiskeylibrary.com/projects/-Users-harjjotsinghh-Documents-Projects-helicon/memory/MEMORY.md.
- Humanizer on every drafted text. No em dashes in Helicon copy. Sentence case. Always "Muse Code", never just "Muse". No country-availability claims. Keep "unofficial, not affiliated with Meta".
- Peerlist: first person singular from Harjot's account. Posts go out on Harjot's personal accounts (X @harjjotsinghh, LinkedIn "Harjot Rana", IG @harjotcodes, Peerlist, YouTube Harjot Codes). No Helicon company page.
- SVG icons only, never Unicode symbol glyphs (emoji are fine; "·" separators stay).
- Voiceovers: Harjot records them himself; declip, then run isolate.py; no clone or TTS; AI label off for real voice.
- Publisher: 12-hour IST times; absolute `path` on every upload_media; thumbnails on by-hand posts; agents never approve or mark posted. Revision loop: list_revision_requests, then update_post, then resubmit_post(id, note).
- YouTube: 3 title+thumbnail pairs per upload. Shorts have no Test & compare, so upload pair 1 as the custom thumbnail. Each upload needs Harjot's go.
- HN: Harjot writes every word. Reddit is IP-banned. Never pay for coverage. marketing/ is never committed. Don't buy SEO tools or call DataForSEO (ask SEO).
- Confirm before publish, send, purchase or delete. Batch questions at the end of a task.

## 7. Gotchas
- PostHog MCP points at the Whiskey Library project. For Helicon, query through marketing/dashboard/.env (project 611283) with a small fetch script.
- The Publisher MCP is often not loaded. Agents call https://publisher.harjot.co/mcp through a temp node script reading the token from agent.env (path in marketing/social-visuals/tools/publisher.mjs), then delete the script. The workers.dev URL also works.
- The Helicon browser profile ~/.agent-browsers/helicon-89bc23 is shared with HEL-REVOICE. Ask before opening it, use one browser at a time, and close it after. `agent-browser-login --check` wrongly shows Bing as logged out.
- Subagents can't ls/read marketing/social-visuals/out/ through Bash (deny rule); render a copy to /tmp for QA.
- Never overwrite handover/NEXT.md (an agent wiped it on 12 Oct; restored from T3 checkpoint e9c167b). Lanes use suffixed NEXT-*.md files.
- Lockfile names are Bash-denied (see the release-lockfile-permissions memory). Repo auto-merge is off: use `gh pr checks --watch`, then `gh pr merge --squash`.
- zsh: no `timeout` binary; `ls -t` is aliased. Gmail connector works in this session and in subagents.

## 8. Live links
- Site https://helicon.sh, demo https://helicon.sh/try, repo https://github.com/HarjjotSinghh/helicon
- Publisher desk https://publisher.harjot.co
- HQ https://helicon-hq.harjjotsinghh.workers.dev (Social tab #social)
- Peerlist project https://peerlist.io/harjot/project/helicon
- Shorts: https://youtube.com/shorts/lwVUf69ldsM (12 Oct, 7:30 PM IST), https://youtube.com/shorts/5T5UJpVKNsI (13 Oct, 7:30 PM IST)
- AI Agents Listing https://aiagentslisting.com/agent/helicon
