# Evidence log

Sample checks made on 23 December 2026 while researching the library.

## Learned

| Finding | Why it matters | Source |
|---|---|---|
| New GitHub apps support only expiring tokens from 5 January 2027 | Integrations built on tokens that never expire will break for new apps | GitHub, Creating an OAuth app |
| Slack requires 10 active workspaces before a Marketplace submission | You must launch with the capped version first | Slack, Marketplace review guide |
| Intuit has rules for AI apps: no training on customer data, and disclosure of agent writes that nobody approved | Affects your model contract and your design, not just a form | Intuit, Publishing requirements |
| Linear's MCP server lets clients register themselves | An agent can do the setup alone on that route | Linear, MCP server |

## Corrected

| First version | After checking |
|---|---|
| Three quotes from Google's audience page looked wrong, because they were missing from the visible text | The text was in collapsed sections. The quotes were right and the check was wrong. The app's page reader now reads hidden text, and a test covers it |
| Intuit's requirements page appeared empty to a plain fetch | It is drawn by JavaScript. It was read in a browser. The agent now flags such pages instead of guessing |
| Quote matching failed when a full stop sat inside the closing quotation mark | A test caught it. Fixed |
| A step said Google contacts you about the security assessment | No page read supported it. Removed |

## Could not verify

- Approval times for QuickBooks production keys, LinkedIn partner access and Google sensitive scopes. None is published on the pages read.
- Whether a Linear OAuth app needs a setting before other workspaces can use it.
- Intuit's 20-day App Store average. It was seen only in a search excerpt, so the guide marks it "inferred".
- Some Slack, LinkedIn and Gmail facts were read through a summarising tool. Each is labelled in the guide.
- Links marked "not opened during research" and endpoint addresses under Settings that no claim covers.
- Automated endpoint checks were not run for the library. Use `npm run probe`.

## First live run: Notion on Gemini's free tier, 23 December 2026

The agent finished in about 2 minutes, paused at least once for the free quota, and published 12 claims. All 12 quotes matched the pages it read.

The main claims were then compared with Notion's documentation through a separate page reader:

| Claim in the guide | Result |
|---|---|
| Users in other workspaces can connect without review or listing | Supported |
| The app must use the "Any workspace" installation scope | Supported. Notion also says this cannot be changed later |
| Marketplace review takes 5 to 10 business days | Supported, but drawn wrongly (below) |

Problems found and fixed:

- **Business days shown as calendar days.** The note said "5 to 10 business days" while the chart used 5 to 10 days. A matching quote did not catch this, because the quote was right and the number derived from it was not. Code now converts it to 7 to 14.
- **Live check on the wrong domain.** The agent checked notion.so, but the developer site is on notion.com. It now also checks the domain where it finds a product's docs. In a later run the agent chose the right domain by itself, so this fallback is covered by a unit test for name matching but has not been seen working live.

## Later Notion runs, same day

- **No answer.** One run failed because Gemini did not answer the first request within 3 minutes. The agent now retries and moves to another free model.
- **True but thin.** The next run published only 3 claims and left out the Marketplace route. Every quote was real, so the evidence check passed it. Thin guides are now sent back once for more research, labelled if they stay short, and never replace a fuller guide.
- **First live-tested claim.** The run after that published 10 claims: 9 documented and 1 tested. The live check read OAuth metadata at mcp.notion.com, which lists a registration endpoint and PKCE S256. The guide first said clients "can register themselves". That went further than the test, because no registration was attempted, so the wording now says self-registration is advertised.

## Setup attempt: registering a GitHub OAuth app by hand, 23 December 2026

The app was registered while following the GitHub guide. The form took about 1 minute with the values ready, and GitHub issued a client ID straight away with no review. The test stopped there: no client secret was created and no user was connected.

| What the form showed | What the guide said | Change |
|---|---|---|
| The field is called "Redirect URI" | "Authorization callback URL", as in GitHub's docs | Uses the name on the form, and mentions the other |
| "Allow wildcard matching", with a security warning | Nothing | Added, with advice to leave it off |
| "Expire user access tokens" is already ticked | That it could still be chosen, not that it is the default | Added |
| Up to 10 redirect URIs | The same | None |

## Zoom on the live site, 23 December 2026

The deployed agent wrote a guide in about 2 minutes on the smallest fallback model. All 8 documented quotes were real, and 2 claims were downgraded because their quotes were not on the page. Comparing it with Zoom's own documentation still found serious gaps:

| The guide | Zoom's documentation |
|---|---|
| "Zoom does not publish a specific review timeframe" | Wrong. A Zoom developer blog post from about 2022 gives a response within 5 business days |
| Two routes: own account, or public review | A beta route exists for a limited number of outside users. Zoom must approve it and says it responds within 3 to 4 business days |

- **Cause:** the agent read 3 setup pages and none about review, then reported not having looked as though it were a finding.
- **Fix:** the agent is sent back if it has not opened a page about review or publishing, with any such links it skipped. If it still does not, the guide says the wait is unknown. Guides now say "no published figure found", never that a provider publishes none.
- **Second bug found:** a badly formatted guide used up the single chance to be sent back for better evidence. Formatting errors no longer count.

**Second Zoom run.** The agent invented page addresses and got at least four 404 errors before finding real pages. After a missing page it now receives real addresses from the site's own index (llms.txt, sitemap or home page), covering both setup and review. This is covered by a test and has not been confirmed on a live run yet.

That run finished after 7 minutes with 1 tested claim and none documented. The red "Approval was not researched" note appeared as intended, but the headline still said review "takes several weeks", which nothing supported. If no review page was read, the code now replaces the headline and removes every waiting time. The agent also receives a list of real documentation pages at the start, instead of only after a wrong guess.
