import type { EngineInterface } from 'claude-code'

import type { TallyGone, TallySession, TallyTests } from '../types'
import { isCode } from './text'

// Languages that mark a function with a keyword, so a text search finds each definition.
// shortcut: Java, C# and C have no such keyword and are left out; they need a real parser.
const FAMILIES = [
  ['js', 'jsx', 'mjs', 'cjs', 'ts', 'tsx', 'mts', 'cts', 'vue', 'svelte'],
  ['py'], ['go'], ['rs'], ['rb'], ['php'], ['swift'], ['kt', 'kts'],
]
const familyOf = (file: string) => FAMILIES.findIndex(exts => exts.includes(file.split('.').pop() ?? ''))
const globs = (exts: string[]) => exts.map(ext => `*.${ext}`)

const NAME = '[[:alpha:]_$][[:alnum:]_$]*'
const S = '[[:space:]]*'
const DEFINITION =
  `(^|[^[:alnum:]_$.])((function|def|func|fn|fun)(${S}\\*${S}|[[:space:]]+)(\\([^)]*\\)${S})?(self\\.)?${NAME}${S}([(<]|$)` +
  `|(const|let|var)[[:space:]]+${NAME}${S}(:[^=]+)?=${S}(async[[:space:]]*)?(function|\\(|${NAME}${S}=>))`
const DEFINED = /(?:const|let|var)\s+([\w$]+)|([\w$]+)\s*[(<]?$/

async function git($: EngineInterface, top: string | undefined, args: string[]) {
  try {
    // No optional locks: this must never get in the way of a git command Claude runs.
    const ran = await $.process.run(['git', '-c', 'core.quotePath=false', ...args], {
      cwd: top ?? (await $.session.root()), env: { GIT_OPTIONAL_LOCKS: '0' }, timeoutMs: 5000,
    })
    return ran.isStdoutTruncated ? null : ran
  } catch {
    return null
  }
}

/** The top folder of the git repository, or null when there is none. */
export async function repoTop($: EngineInterface) {
  const ran = await git($, undefined, ['rev-parse', '--show-toplevel'])
  return ran?.exitCode === 0 ? ran.stdout.trim() : null
}

async function grep($: EngineInterface, top: string, args: string[]) {
  const ran = await git($, top, ['grep', '-I', '-z', '--no-color', '--no-column', '--untracked', ...args])
  // 1 is "nothing found".
  return ran === null || ran.exitCode > 1 ? null : ran.stdout.split('\n').filter(line => line !== '')
}

export type Functions = { top: string; list: TallyGone[] }

/** Every function defined in the repository now. */
export async function functions($: EngineInterface): Promise<Functions | null> {
  const top = await repoTop($)
  if (top === null) return null
  const lines = await grep($, top, ['--no-line-number', '-oE', '-e', DEFINITION, '--', ...globs(FAMILIES.flat())])
  if (lines === null) return null
  const list = lines.flatMap(line => {
    const [file = '', text = ''] = line.split('\0')
    const found = DEFINED.exec(text.trim())
    const name = found?.[1] ?? found?.[2]
    return name === undefined ? [] : [{ name, file }]
  })
  return { top, list }
}

/** The functions of `known` that nothing defines any more. */
export function missing(known: TallyGone[], now: Functions): TallyGone[] {
  const defined = new Set(now.list.map(f => `${familyOf(f.file)} ${f.name}`))
  const seen = new Set<string>()
  return known.filter(f => {
    const key = `${f.file} ${f.name}`
    if (seen.has(key) || defined.has(`${familyOf(f.file)} ${f.name}`)) return false
    seen.add(key)
    return true
  })
}

/** The lines of one file that call `gone`. `lines` are all its lines that hold the name. */
export function callsIn(gone: TallyGone, file: string, lines: { at: string; text: string }[]) {
  const name = gone.name.replace(/\$/g, '\\$')
  const isHome = file === gone.file
  const family = familyOf(file)
  // JavaScript and Python files must import a name to use it; without that it is another function of the same name.
  const isImported = lines.some(l => new RegExp(`\\b(?:import|require|from)\\b|^\\s*${name}(?:\\s+as\\s+\\w+)?\\s*,?\\s*$`).test(l.text))
  const parts = gone.file.replace(/\.\w+$/, '').split('/').slice(-2).map(p => p.replace(/[^\w]/g, '.'))
  const bare = isHome || isImported || family > 1 ? `(?<![\\w$.])${name}\\s*(?:\\?\\.)?\\(${family === 0 ? `|<${name}(?![\\w$])` : ''}|` : ''
  const call = new RegExp(`${bare}(?<![\\w$.])(?:${[...parts, ...(isHome ? ['this', 'self', 'cls'] : [])].join('|')})\\.${name}\\s*\\(`)
  const isMethod = new RegExp(`^\\s*(?:(?:async|static|public|private|protected|override|get|set)\\s+)*\\*?${name}\\([^)]*\\)\\s*(?::[^={]+)?\\{\\s*$`)
  return lines.filter(l => call.test(l.text) && !isMethod.test(l.text) && !/^\s*(?:\/\/|#|\*|\/\*)/.test(l.text))
}

/** Where the missing functions are still called, and which of them are. */
export async function openCallers($: EngineInterface, top: string, gone: TallyGone[]): Promise<Pick<TallySession, 'gone' | 'callers'>> {
  const still: TallyGone[] = []
  const places = new Set<string>()
  for (const one of gone) {
    const family = FAMILIES[familyOf(one.file)] ?? []
    const byFile = new Map<string, { at: string; text: string }[]>()
    for (const line of (await grep($, top, ['-nwF', '-e', one.name, '--', ...globs(family)])) ?? []) {
      const [file = '', at = '', text = ''] = line.split('\0')
      byFile.set(file, [...(byFile.get(file) ?? []), { at, text }])
    }
    const calls = [...byFile].flatMap(([file, lines]) => callsIn(one, file, lines).map(l => `${file}:${l.at}`))
    if (calls.length > 0) still.push(one)
    calls.forEach(place => places.add(place))
  }
  return { gone: still, callers: { count: places.size, first: [...places].slice(0, 2) } }
}

/** The changed code files since `head` with their times: the same text means the same code, before and after a commit. */
async function changedFiles($: EngineInterface, top: string, head: string) {
  const changed = await git($, top, ['diff', '--name-only', '-z', head])
  const added = await git($, top, ['ls-files', '-z', '--others', '--exclude-standard'])
  if (changed?.exitCode !== 0 || added?.exitCode !== 0) return null
  const files = [...new Set((changed.stdout + added.stdout).split('\0'))].filter(f => f !== '' && isCode(f)).sort()
  const stamps = await Promise.all(files.map(async f => `${f} ${await $.fs.stat(`${top}/${f}`).then(s => s.mtimeMs, () => 'deleted')}`))
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(stamps.join('\n')))
  return [...new Uint8Array(hash)].map(b => b.toString(16).padStart(2, '0')).join('')
}

export async function codeNow($: EngineInterface): Promise<TallyTests['code']> {
  const top = await repoTop($)
  const head = top === null ? null : await git($, top, ['rev-parse', 'HEAD'])
  if (top === null || head?.exitCode !== 0) return null
  const files = await changedFiles($, top, head.stdout.trim())
  return files === null ? null : { head: head.stdout.trim(), files }
}

/** Marks a test result stale once the code differs from what was tested. */
export async function recheck($: EngineInterface, tests: TallyTests | null): Promise<TallyTests | null> {
  if (tests === null || tests.isStale || tests.code === null) return tests
  const top = await repoTop($)
  const files = top === null ? null : await changedFiles($, top, tests.code.head)
  return files === null || files === tests.code.files ? tests : { ...tests, isStale: true }
}
