# Tally Up

![The Tally Up bar with sample numbers: three meters for the 5-hour limit, the weekly limit and the chat size, with cost, tokens and agent time below them, and snow falling behind.](tally-up.png)

Tally Up adds a small bar above the prompt in Claude Code. It shows how close you are to your plan limits, what your work with Claude has used, and what Claude looked up or changed for you. It also warns you about things that are easy to miss, such as a conversation that is getting long.

You choose what it shows. Every part has its own on/off switch.

It works in the desktop app and in the terminal. If another add-on also draws above the prompt, you see both.

**The cost is an estimate, not a bill.** Claude Code works it out on your computer. If you use Claude through a plan, work inside the plan is not charged in dollars. For real costs, look at your invoice or ask your Claude admin.

## What each part means

| Part | What it tells you |
| --- | --- |
| **Minimize / Details** | Folds the bar to one line, or opens it again. Tally Up remembers your choice. |
| **Choose** | Opens the on/off switches. Click a part to turn it on or off, then click **Done**. Your choice counts for all your sessions. |
| **5-hour limit** and **Weekly limit** | How much of your Claude plan you have used, and when each limit resets. It turns yellow at 80% and red at 95%. You see it only if you use Claude through a plan. When you open a session again, you see the last known figure until Claude's next reply. **Has reset** means that a new period began and there is no new figure yet. |
| **Chat size** | How full this chat is. A long chat uses more of your plan with every message. From 50% it turns yellow and says **getting long**: start a new session for a new topic. |
| **Est. cost** | Estimated dollars for this session, from Claude Code's own session usage. Next to it: the last turn. |
| **Today** and **7 days** | Estimated cost and number of chats for all your Claude Code sessions on this computer in which Tally Up was on. 7 days includes today. |
| **Tokens** | Everything Claude read and wrote, with cached tokens and subagents included. A token is a short piece of text, a little less than a word. Next to it: the number of turns. |
| **Agent time** | The length of every turn added up, subagents included. When agents work at the same time, each one counts, so this can be longer than the time you waited. |
| **Subagents** | Helpers that Claude started to do a part of the work: how many, how many work now, and their part of the cost. You see it only when there are some. |
| **Looked up** | How many times Claude read or searched something, for each connector, such as Notion or Slack. **Web** means web searches and web pages. |
| **Changed** | How many times Claude sent, created or edited something through a connector. For example, **Slack 1** can be one message sent. |
| **Callers open** | A warning. Claude removed or renamed a function, but other code still calls it, so that code will probably break. It names the first two places. You see it only when there is a problem. Ask Claude: "fix the callers that are still open". |
| **Tests** | The result of the last test run that Claude did: **Passed**, **Failed**, or **Stale**. Stale means that code changed after the run, so the result no longer counts. You see it only after a first test run. |
| **Falling snow** | Just for fun: snow that falls behind the bar, in the desktop app only. Turn it off in **Choose**. It rests when the app is in the background and when your computer is set to reduce motion. You do not see it in the minimized bar or in **Choose**. |

A **turn** is one round of work by Claude, usually one message from you and the reply.

`/clear` starts everything from zero, except **Today** and **7 days**. When you resume a session, its numbers come back.

## Install

You need Claude Code.

1. In the terminal, start Claude Code and send these two lines, one at a time:

```
/plugin marketplace add Sean-Staggs/tally-up
```

```
/plugin install tally-up@sean-staggs
```

2. Start a new session. The bar appears above the prompt.

## Remove

- **Desktop app:** click **+** next to the prompt box, then **Plugins**, then **Manage plugins**. Find **tally-up**, then turn it off or uninstall it.
- **Terminal:** send `/plugin`, press Tab to go to **Installed**, open **tally-up**, then choose **Disable plugin** or **Uninstall**.
- **If you turned it on on claude.ai:** turn it off there.

This does not change your other add-ons.

## Use your organization's own token prices

By default, Claude Code uses list prices. If your organization pays other prices, an admin can enter them once for everyone. Tally Up then shows the new figures without a change to Tally Up. Claude Code reads this setting only from the organization's managed settings. It ignores it in personal settings.

An admin opens [Organization settings > Claude Code > Managed settings](https://claude.ai/admin-settings/claude-code) on claude.ai and adds this:

```json
{
  "modelPricing": {
    "overrides": {
      "claude-sonnet-4-6": {
        "input": 2.4,
        "output": 12,
        "cacheRead": 0.24,
        "cacheWrite5m": 3,
        "cacheWrite1h": 6
      }
    }
  }
}
```

The numbers above are examples, not real prices. Each one is US dollars per million tokens. Add one block for each model. For one flat discount on everything, use `{ "modelPricing": { "multiplier": 0.85 } }` instead, which means 85% of the normal price. See the [Claude Code settings reference](https://code.claude.com/docs/en/settings-reference#modelpricing).

## Privacy

- Tally Up sends nothing off your computer and keeps no log.
- It adds nothing to Claude's instructions.
- It saves your choices (Minimize or Details, and which parts are on) on your computer.
- It saves this session's totals in the session file that Claude Code already keeps, so that a resumed session can continue from them. That includes which connectors Claude used, but not what Claude read or wrote there.
- For **Today** and **7 days** it saves two numbers for each day: chats and cost. It saves no text and no session names, and it deletes each day after 7 days. If you turn this part off, it stops saving them.
- It saves the last known plan limits: the percent and the time of the reset.
- To find open callers and stale tests, it runs `git` commands that only read your project.

## Good to know

- If a part cannot work, Tally Up leaves it out. For example, without a git repository there is no **Callers open**, and **Stale** follows only the files that Claude edits directly.
- **Looked up** and **Changed** go by what each connector says about its tools, and by the tool's name. They can be wrong for an unusual tool. They leave out calls that failed, files on your computer, and clicks in a browser.
- Tally Up recognizes these connectors: Notion, Slack, Gmail, Google Drive, Google Calendar, Salesforce and Asana. In the desktop app, the rest show as **Other connectors**.
- **Today** and **7 days** do not include claude.ai chats, your phone or other computers.
- In a narrow window, the bar leaves out the small grey notes.
- A new on/off choice shows in your other open sessions at their next update.
- **Callers open** is a text search, not a full check. It can miss a call. It covers JavaScript, TypeScript, Python, Go, Rust, Ruby, PHP, Swift and Kotlin.
- **Tests** covers common test commands. It ignores test runs in the background, because their result comes later.
- Counting starts when Tally Up is first on. In a session that is already open, the cost includes earlier work, but turns, tokens and time do not.
- Claude Code makes some requests of its own, for example to name a session or to summarize a long conversation. They can add to the cost, but Tally Up cannot see their tokens.
- Use an up-to-date Claude Code. Tally Up was tested on 2.1.354 and 2.1.300, on a Mac. On 2.1.300, a resumed session starts its own numbers again from zero.

## For developers

`claude plugin validate .` checks the plugin. `claude plugin test .` runs the tests.

## License

[MIT](LICENSE)
