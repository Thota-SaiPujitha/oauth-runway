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
- Live endpoint checks were not run for the library. Use `npm run probe`.
