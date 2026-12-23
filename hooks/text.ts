// Plain text in, plain values out: number formats and test-run detection.

export const money = (usd: number) => (usd > 0 && usd < 0.01 ? '<$0.01' : `$${usd.toFixed(2)}`)

export function count(n: number) {
  if (n < 1000) return String(n)
  if (n < 999_950) return `${(n / 1000).toFixed(1)}K`
  return `${(n / 1_000_000).toFixed(1)}M`
}

export function time(ms: number) {
  const s = Math.round(ms / 1000)
  if (s < 60) return `${s}s`
  if (s < 600) return `${Math.floor(s / 60)}m ${s % 60}s`
  if (s < 3600) return `${Math.floor(s / 60)}m`
  return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`
}

/** When something resets: the time if that is today, else the day. */
export function when(iso: string, now: number) {
  const at = new Date(iso)
  return at.toDateString() === new Date(now).toDateString()
    ? at.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
    : at.toLocaleDateString([], { weekday: 'short' })
}

const DOCS = /\.(md|mdx|txt|rst|pdf|png|jpe?g|gif|svg|webp|csv|log)$/i
export const isCode = (path: string) => !DOCS.test(path)

// What may stand in front of a test command: variables, wrappers, a path to the tool.
const LEAD =
  /^(?:\w+=\S*|time|env|sudo|timeout \S+|npx(?: -y| --yes)?|bunx|(?:pnpm|yarn) (?:exec|dlx)|(?:uv|poetry|pipenv) run|bundle exec|python[\d.]* -m)\s+|^\S*\/(?=[\w.-]+(?:\s|$))/
const RUNNER = new RegExp(
  '^(?:' +
    [
      String.raw`(?:npm|pnpm|yarn|bun)\b(?!.* (?:i|install|add|ci|view|info|remove|uninstall|publish|init|create)\b)(?: .*)? (?:t|tests?)(?:[:-][\w:-]+)?`,
      String.raw`vitest|jest|mocha|ava|pytest|py\.test|unittest|tox|nox|rspec|phpunit|pest|ctest`,
      String.raw`playwright test|cypress run|node .*--test|php artisan test|claude plugin test`,
      String.raw`(?:go|deno|dotnet|swift|flutter|dart|mix|rails) test|cargo (?:test|nextest)|rake (?:test|spec)|make (?:test|check)`,
      String.raw`(?:mvnw?|gradlew?|xcodebuild) .*\b(?:test|verify)`,
      String.raw`(?:node|python[\d.]*|bash|sh|ruby|bun|deno run) (?:\S*\/)?(?:tests?|test[_.-][\w.-]+|[\w.-]+[_.-]test)\.\w+`,
    ].join('|') +
    ')(?:\\s|$)',
)
const NOT_A_RUN = /(?:^|\s)(?:--version|--help|-h|--list|--collect-only|--co)(?:\s|$)/

/** Whether a shell command runs tests, and whether its exit code is the tests' own. */
export function testRun(command: string): { isLast: boolean; isFirst: boolean } | null {
  const bare = command
    .replace(/<<-?\s*(['"]?)(\w+)\1[\s\S]*?\n\s*\2(?=\s|$)/g, '')
    .replace(/'[^']*'|"(?:\\.|[^"\\])*"/g, 'q')
    .replace(/\d?>&\d|&>/g, '')
    .replace(/\\\n/g, ' ')
  const parts = bare.split(/&&|\|\||[;|&\n]/).map(p => p.trim()).filter(p => p !== '' && !p.startsWith('#'))
  const at = parts.findIndex(part => {
    let rest = part
    while (LEAD.test(rest)) rest = rest.replace(LEAD, '')
    return RUNNER.test(rest) && !NOT_A_RUN.test(rest)
  })
  if (at < 0) return null
  return { isLast: at === parts.length - 1, isFirst: parts.slice(0, at).every(p => /^(?:cd|export|source|set)\b/.test(p)) }
}

const DID_NOT_RUN = /command not found|missing script|no test specified|no tests? (?:found|ran|to run)|no such file|cannot find module|interrupted|timed out/i
const FAILED = /\b[1-9]\d* (?:failed|failing|failures?|errors?)\b|\bfail(?:ed|ures?)?:? [1-9]|^\s*(?:FAIL|FAILED|not ok|--- FAIL)\b|test failed/im
const PASSED = /\b[1-9]\d* (?:passed|passing|tests?|examples?)\b|\bpass(?:ed)?:? [1-9]|^\s*(?:PASS|OK|ok)\b/im

/** true passed, false failed, null when the output does not say. */
export function testResult(run: { isLast: boolean; isFirst: boolean }, isError: boolean, text: string): boolean | null {
  if (run.isLast && !isError) return true
  if (FAILED.test(text)) return false
  if (run.isLast && run.isFirst) return DID_NOT_RUN.test(text) ? null : false
  // Something else in the command may have set the exit code, so only the output can tell.
  return PASSED.test(text) ? !run.isLast : null
}
