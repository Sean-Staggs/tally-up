// Which connector a tool belongs to, and whether a call looked something up or changed it.

// The app's own tools and the browsers: a click does not say whether it changed something.
const NOT_A_SOURCE =
  /^(?:ccd_|claude-in-chrome$|Claude_Browser$|Claude_Code_|computer-use$|visualize$|terminal$|mcp-registry$|scheduled-tasks$|plugin-authoring$|claude-code-remote$)/
const LOOKS = new Set('check count describe download fetch find follow get guide list lookup query read search show suggest view'.split(' '))
const CHANGES = new Set((
  'add append apply archive assign batch cancel clear close copy create delete draft edit forward give import insert invite label mark ' +
  'merge move patch post publish remove rename reply request resolve respond restore save schedule send set share submit transition trash ' +
  'unarchive unassign unlabel unmark unshare untrash update upload write'
).split(' '))

// The desktop app names a connector by an ID code. These tools tell which connector it is.
// shortcut: a connector that is not here shows as "Other connectors"; add a line for one that people use a lot.
const KNOWN: [RegExp, string][] = [
  [/^notion-/, 'Notion'],
  [/^slack_/, 'Slack'],
  [/^(?:search_threads|get_thread)$/, 'Gmail'],
  [/^(?:search_files|read_file_content|download_file_content)$/, 'Google Drive'],
  [/^(?:list_events|search_events|create_event)$/, 'Google Calendar'],
  [/^(?:soqlQuery|getObjectSchema)$/, 'Salesforce'],
  [/^(?:search_tasks|get_my_tasks)$/, 'Asana'],
]
const CODE = /^[0-9a-f]{8}-[0-9a-f-]{27}$/
const parts = (tool: string) => /^mcp__(.+?)__(.+)$/.exec(tool)?.slice(1) ?? []

/** `names`, with the connector of this tool added once one of its tools gives it away. */
export function learn(tool: string, names: Record<string, string>): Record<string, string> {
  const [server = '', name = ''] = parts(tool)
  const found = CODE.test(server) && !names[server] ? KNOWN.find(([tools]) => tools.test(name))?.[1] : undefined
  return found === undefined ? names : { ...names, [server]: found }
}

/** The source a tool call used, or null for a tool that is none. */
export function sourceOf(tool: string, names: Record<string, string>): string | null {
  if (tool === 'WebSearch' || tool === 'WebFetch') return 'Web'
  const [server] = parts(tool)
  if (server === undefined || NOT_A_SOURCE.test(server)) return null
  if (CODE.test(server)) return names[server] ?? 'Other connectors'
  const plain = server.replace(/^(?:claude_ai|plugin_[^_]+)_/, '').replace(/[-_]+/g, ' ').trim()
  return plain.charAt(0).toUpperCase() + plain.slice(1)
}

/** Whether a tool changes something, by the first word of its name that tells. */
export function isChange(tool: string): boolean {
  const words = tool.replace(/^mcp__.+?__/, '').replace(/([a-z])([A-Z])/g, '$1_$2').toLowerCase().split(/[-_]/)
  return CHANGES.has(words.find(w => LOOKS.has(w) || CHANGES.has(w)) ?? '')
}

export const plus = (counts: Record<string, number>, name: string) => ({ ...counts, [name]: (counts[name] ?? 0) + 1 })

/** The three largest, as "Notion 6, Slack 3, Gmail 1 +2 more". */
export function top(counts: Record<string, number>): string {
  const all = Object.entries(counts).sort((a, b) => b[1] - a[1])
  const more = all.length - 3
  return all.slice(0, 3).map(([name, n]) => `${name} ${n}`).join(', ') + (more > 0 ? ` +${more} more` : '')
}
