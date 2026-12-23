# OAuth Runway

How long until your users can connect? OAuth Runway tells someone building an AI agent how much work a provider's OAuth app takes, how long approval may take, what could block it, and what to do next. If an app is not in the library, an agent investigates it while you watch and publishes a guide with its own link.

**Live site:** https://oauth-runway-hg9y.onrender.com (free hosting, so the first visit can take about a minute to wake up)

## Run it

Needs Node 22.9 or newer. There are no dependencies to install.

```bash
cp .env.example .env     # add one key for live investigations
npm start                # http://localhost:3000
npm test
```

Live investigations run on Gemini (`GEMINI_API_KEY`, which has a free tier) or Claude (`ANTHROPIC_API_KEY`). The evidence checks are the same for both.

Without a key, the library works and live runs explain why they are off.

**Deploy on Render:** push this folder to GitHub, choose New, then Blueprint, select the repo, and enter one of the two keys. Free hosts lose generated guides on restart unless you add the two Upstash variables in `.env.example`.

| Command | What it does |
|---|---|
| `npm run generate -- "Notion"` | Investigate one app from the terminal |
| `npm run generate -- --batch apps.txt` | Investigate a list, one name per line |
| `npm run verify` | Re-read the page behind every quote in the library and record the result |
| `npm run probe -- linear mcp.linear.app` | Read live OAuth metadata and attach it to a guide |

## The problem, as I understand it

A provider OAuth app is a product's registration with a provider. It is created once and gives a client ID and secret. Each user then approves that app and gets their own token. Developers often plan for the second part, which is code. The first part can hide a review, a partner programme or a security audit, and they find out late.

"Is Slack easy?" has no single answer. Slack is easy for your own workspace, capped for unlisted customers, and takes months for the Marketplace. So the guide is organised by **who needs to connect**, not by provider.

## Key decisions

1. **Routes on one time axis.** Each guide separates your own account, testers and any customer. Work and waiting are drawn separately, because work can be sped up and waiting cannot.
2. **The code judges evidence, not the model.** A "documented" claim must quote a page fetched in that run, and the server checks that the words are there. A "tested" claim must point to a recorded live check. Failures go back to the agent once. If they still fail, they are downgraded in public.
3. **No invented waits.** A guide may only say it found no review time after the agent has opened a page about review or publishing. Otherwise the wait is shown as unknown. Hands-on time is always labelled an estimate.
4. **Difficulty is a fixed rule** (`routeLevel` in `lib/schema.js`), so a live guide and a library guide can be compared.
5. **Every step has an owner:** the agent, the developer, or the agent drafting and the developer submitting. "Copy brief for a coding agent" hands the guide over with instructions to stop before sign-in, legal terms and submissions.
6. **"Do you need this at all?" comes first.** Guides show when Composio's directory lists a managed app.
7. **Look for self-registration early.** Some providers let software register its own OAuth client. Linear does for its MCP server. That can remove the human step, so the agent checks before reading anything else.

I chose six guides with different obstacles over many similar ones: GitHub (none), Linear (self-registration), Slack (a cap, then a long review), QuickBooks (a questionnaire), LinkedIn (partner approval) and Gmail (verification and a security assessment). The batch command is the path to 100, with a person reviewing each guide before it joins the library.

## What was checked

See [docs/evidence.md](docs/evidence.md) for what was learned, corrected and left open.

- The exact wording of library quotes was confirmed on the live provider pages in a browser on 23 December 2026.
- Tests cover the evidence checker, address safety and a full agent run against a scripted model that cites a made-up quote.
- One real setup: a GitHub OAuth app was registered by hand while following the guide. It took about 1 minute and corrected the guide in three places.
- **Not done:** no user was connected through that app, and no provider approval was submitted. Outside GitHub, library claims come from documentation, not testing.

## Limitations

- The agent cannot read docs that are drawn by JavaScript, Intuit's for example. It says so and records the gap. A headless browser is the obvious next step.
- A matching quote proves the page says it, not that the agent understood it or that the provider follows it.
- On Gemini's free tier, runs pause when a quota is reached and stop when the daily quota is gone. Google may use free-tier requests to improve its products. The agent only sends the submitted app name and public web pages.
- Hands-on times are estimates, not measurements.
- Running jobs live in memory, so a restart ends them. Rate limits are per server and basic.
- The agent does not sign in anywhere. It cannot see console screens that appear only after login.
- `ALLOW_REGISTRATION=1` creates real clients at providers. It is off by default and never stores credentials.

## Layout

`lib/agent.js` investigation loop, `lib/gemini.js` Gemini adapter, `lib/evidence.js` claim checker, `lib/probe.js` live OAuth checks, `lib/net.js` guarded fetching, `lib/schema.js` guide format and difficulty rule, `data/guides` library, `server.js` web server, `public` interface.

Built with Claude as the coding and research agent.
