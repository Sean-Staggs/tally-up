import { expect, mock, test } from 'claude-code/testing'

import { callsIn, missing } from './code'
import { addToToday, dayOf } from './days'
import { isChange, learn, sourceOf, top } from './sources'
import { count, money, testResult, testRun, time, when } from './text'

const BAR = {
  plugin: 'tally-up',
  component: 'AbovePrompt',
  requestId: 'band',
  props: {
    hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 20, bodyColumns: 100,
    scroll: { offset: 0, bodyRows: 20 }, view: {},
  },
} as const
const SURFACES = ['terminal', 'desktop', 'vscode', 'mobile'] as const
const usage = (n: number) => ({
  input_tokens: n, output_tokens: n, cache_read_input_tokens: n, cache_creation_input_tokens: n, model: 'm',
})
const done = { answer: '', isAborted: false, reason: 'answer' as const }
const NO_GIT = { exitCode: 128, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false }

test('numbers read plainly', async () => {
  expect([money(0), money(0.004), money(1.234)]).toEqual(['$0.00', '<$0.01', '$1.23'])
  expect([count(950), count(45_300), count(999_999), count(4_520_000)]).toEqual(['950', '45.3K', '1.0M', '4.5M'])
  expect([time(4_400), time(83_000), time(884_000), time(3_900_000)]).toEqual(['4s', '1m 23s', '14m', '1h 5m'])
})

test('test commands are told from other commands', async () => {
  for (const yes of [
    'npm test', 'npm run test:unit -- --watch=false', 'cd app && CI=1 npx vitest run', 'pnpm -F web test',
    'python3 -m pytest -q tests/', 'uv run pytest', 'go test ./...', 'node --test', 'node tests/foo.test.js',
    './node_modules/.bin/jest src', './gradlew test', 'npm test 2>&1 | tail -20', 'timeout 60 cargo test',
  ]) expect([yes, testRun(yes) !== null]).toEqual([yes, true])
  for (const no of [
    'ls', 'npm install jest', 'pip install pytest', 'grep -r "npm test" .', 'cat pytest.ini', 'git commit -m "fix; npm test"',
    'npm run build', 'pytest --version', 'echo npm test', 'which jest', "cat > a.sh <<'E'\nnpm test\nE", 'git log --grep test',
  ]) expect([no, testRun(no) !== null]).toEqual([no, false])
})

test('a result is claimed only when the output or the exit code says it', async () => {
  const of = (command: string, isError: boolean, text: string) => testResult(testRun(command)!, isError, text)
  expect(of('npm test', false, '')).toBe(true)
  expect(of('npm test', true, 'Exit code 1')).toBe(false)
  expect(of('npm test', true, 'npm error Missing script: "test"')).toBe(null)
  expect(of('npm test | tail -5', false, 'Tests: 2 failed, 5 passed')).toBe(false)
  expect(of('npm test | tail -5', false, 'Tests: 0 failed, 5 passed')).toBe(true)
  expect(of('npm test > out.txt; echo done', false, 'done')).toBe(null)
  expect(of('npm run build && npm test', true, 'build error')).toBe(null)
  expect(of('npm run build && npm test', true, '5 passed, coverage too low')).toBe(false)
  expect(of('npm test && git push', true, '5 passed\nrejected')).toBe(true)
  expect(of('npm test && git push', true, 'rejected')).toBe(null)
})

test('a removed function counts only where it is still called', async () => {
  const now = { top: '/r', list: [{ name: 'kept', file: 'src/b.ts' }] }
  const gone = { name: 'load', file: 'src/a.ts' }
  expect(missing([gone, gone, { name: 'kept', file: 'src/a.ts' }], now)).toEqual([gone])

  const calls = (file: string, ...text: string[]) => callsIn(gone, file, text.map((t, i) => ({ at: String(i + 1), text: t }))).map(l => l.at)
  expect(calls('src/a.ts', 'load(1)', '// load(2)', 'x.load(3)', '  load(id) {', 'this.load()')).toEqual(['1', '5'])
  expect(calls('src/c.ts', "import { load } from './a'", 'const x = load(1)')).toEqual(['2'])
  expect(calls('src/c.ts', '  load,', '<load />')).toEqual(['2'])
  expect(calls('src/c.ts', 'function f(load) {', '  load(1)')).toEqual([])
  expect(calls('src/c.ts', 'a.load(1)')).toEqual(['1'])
})

test('a connector is named, and a look-up is told from a change', async () => {
  const id = '4bc154dd-8538-4992-a1ae-78a81c166978'
  // One tool gives the connector away; from then on its other tools count for it too.
  expect(sourceOf(`mcp__${id}__create_draft`, learn(`mcp__${id}__create_draft`, {}))).toBe('Other connectors')
  const names = learn(`mcp__${id}__search_threads`, {})
  expect(names).toEqual({ [id]: 'Gmail' })
  expect(sourceOf(`mcp__${id}__create_draft`, learn(`mcp__${id}__create_draft`, names))).toBe('Gmail')
  expect(learn('mcp__linear__search_threads', {})).toEqual({})
  expect(learn('Bash', {})).toEqual({})
  expect(sourceOf('mcp__claude_ai_Google_Drive__search_files', {})).toBe('Google Drive')
  expect(sourceOf('mcp__plugin_slack_slack__slack_send_message', {})).toBe('Slack')
  expect(sourceOf('WebFetch', {})).toBe('Web')
  for (const none of ['Bash', 'Read', 'mcp__ccd_turn__wrap_up', 'mcp__claude-in-chrome__computer']) expect([none, sourceOf(none, {})]).toEqual([none, null])

  for (const yes of [
    'slack_send_message', 'slack_send_message_draft', 'notion-update-page', 'notion-create-view', 'create_draft', 'page_publish',
    'createJiraIssue', 'batch_clear_values', 'update', 'notion-calendar-create-events',
  ]) expect([yes, isChange(`mcp__x__${yes}`)]).toEqual([yes, true])
  for (const no of [
    'notion-get-suggested-edit', 'get-current-update-draft', 'list_file_revisions', 'notion-search', 'soqlQuery', 'read', 'whoami', 'download_file_content',
  ]) expect([no, isChange(`mcp__x__${no}`)]).toEqual([no, false])
  expect(isChange('WebSearch')).toBe(false)

  expect(top({})).toBe('')
  expect(top({ Slack: 1, Notion: 6, Gmail: 3, Web: 2, Asana: 1 })).toBe('Notion 6, Gmail 3, Web 2 +2 more')
})

test('a limit resets at a time today or on a later day', async () => {
  const noon = new Date(2026, 11, 21, 12).getTime()
  expect(dayOf(noon)).toBe('2026-12-21')
  expect(when(new Date(2026, 11, 21, 21, 20).toISOString(), noon)).toMatch(/^9:20\sPM$/)
  expect(when(new Date(2026, 11, 28, 9).toISOString(), noon)).toBe('Mon')
})

test('the daily totals keep seven days and survive two sessions that write at once', async () => {
  const noon = new Date(2026, 11, 21, 12).getTime()
  const one = { sessions: 1, usd: 1 }
  let days: Record<string, object> = { '2026-12-14': one, '2026-12-15': one }
  let version = 1
  let isBeaten = false
  const store = {
    get: async () => ({ value: days, version }),
    set: async (_: string, value: typeof days, { ifVersion }: { ifVersion: number }) => {
      if (!isBeaten) {
        // Another session writes between our read and our write.
        isBeaten = true
        days = { ...days, '2026-12-21': one }
        version++
      }
      if (ifVersion !== version) return { isSet: false, version }
      days = value
      return { isSet: true, version: ++version }
    },
  }
  await addToToday({ store } as never, noon, { sessions: 1, usd: 2 })
  expect(days).toEqual({ '2026-12-15': one, '2026-12-21': { sessions: 2, usd: 3 } })
})

const world = (on: Parameters<typeof mock.store>[0], usage: () => object, agents: () => object[], store?: Record<string, unknown>, version = () => '2.1.354') => {
  mock.store(on, store)
  on('session.usage', () => ({ value: { startedAt: 0, context: { window: 500_000 }, rateLimits: [], ...usage() } as never }))
  on('session.measure', (_, e) => ({ changed: e.changed }) as never)
  on('session.root', () => ({ value: '/r' }))
  on('session.version', () => ({ value: { version: version(), base: version() } }))
  on('agent.list', () => ({ value: agents() as never }))
  on('process.run', () => ({ value: NO_GIT }))
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('turn.complete', () => ({ text: '' }))
}

test('plan limits, conversation, days, subagents and sources, each with a switch', async ($, on) => {
  const start = new Date(2026, 11, 21, 12).getTime()
  const clock = mock.clock(on, { now: start })
  let usd = 0
  let isRunning = true
  let context: object = { window: 500_000 }
  let rateLimits: object[] = []
  world(
    on, () => ({ context, rateLimits, cost: { usd } }), () => [{ id: 'one', status: isRunning ? 'running' : 'completed', cost: { usd: 0.5 } }],
    { days: { '2026-12-14': { sessions: 9, usd: 90 }, '2026-12-15': { sessions: 1, usd: 5 } } },
  )
  on('tool.call', (_, e) => (String(e.tool).includes('fail') ? { result: '', text: 'no', isError: true } : { result: {} }) as never)

  const all = async () => {
    const ui = await $.ui.mount({ ...BAR, surface: 'desktop' })
    const found = (await ui.findAll({ type: 'Text' })).map(t => t.text)
    await ui.unmount()
    return found
  }
  const press = async (key: string) => {
    const ui = await $.ui.mount({ ...BAR, surface: 'desktop' })
    await ui.press({ key })
    await ui.unmount()
  }

  // Nothing known yet: only what always has a figure.
  expect((await all()).filter(t => /limit|Chat size|Subagents|Looked|Changed/.test(t))).toEqual([])

  await $.turn.start({ text: 'a', turnId: '1' })
  await $.turn.start({ text: 'b', turnId: 'x', agentId: 'one' })
  expect(await all()).toEqual(expect.arrayContaining(['Subagents', '1', '1 working']))
  context = { window: 500_000, tokens: 142_680, percent: 29 }
  rateLimits = [
    { kind: 'five_hour', percentUsed: 76.4, resetsAt: new Date(2026, 11, 21, 21, 20).toISOString() },
    { kind: 'seven_day', percentUsed: 23, resetsAt: new Date(2026, 11, 28, 9).toISOString() },
  ]
  usd = 2
  isRunning = false
  await $.turn.complete({ ...done, turnId: 'x', agentId: 'one', durationMs: 1, usage: usage(100) })
  await $.turn.complete({ ...done, turnId: '1', durationMs: 1, usage: usage(150) })
  let now = await all()
  expect(now).toEqual(expect.arrayContaining(['5-hour limit', '76%', 'Weekly limit', '23%', 'resets Mon', 'Chat size', '29%', '25% of cost']))
  expect(now.find(t => /^resets/.test(t))).toMatch(/^resets 9:20\sPM$/)
  // Seven days count: the 15th is in, the 14th is gone.
  expect(now).toEqual(expect.arrayContaining(['Today', '$2.00', '1 chat', '7 days', '$7.00', '2 chats']))

  // Connectors: look-ups, a change, and a failed call that does not count.
  const id = '00000000-0000-4000-8000-000000000001'
  for (const tool of [`mcp__${id}__notion-search`, `mcp__${id}__notion-fetch`, `mcp__${id}__notion-update-page`, `mcp__${id}__fail`, 'WebSearch', 'mcp__ccd_turn__wrap_up']) {
    await $.tool.call({ tool, query: 'x' } as never)
  }
  now = await all()
  expect(now).toEqual(expect.arrayContaining(['Looked up', 'Notion 2, Web 1', 'Changed', 'Notion 1']))

  // Every width draws. In a wide window there are three equal columns, and each figure stands under the meter it belongs to.
  type Node = { type: string; props: Record<string, unknown>; children?: unknown[] }
  const kids = (n: Node) => (n.children ?? []).filter((c): c is Node => typeof c === 'object' && c !== null && 'type' in c)
  const textOf = (n: Node): string => (n.children ?? []).map(c => (typeof c === 'string' ? c : textOf(c as Node))).join('')
  for (const surface of SURFACES) {
    for (const bodyColumns of [30, 60, 90, 160]) {
      const ui = await $.ui.mount({ ...BAR, props: { ...BAR.props, bodyColumns }, surface })
      const boxes = (await ui.findAll({ type: 'Box' })).map(b => kids(b as Node))
      const columns = boxes.find(b => b.length === 3 && b.every((c, i) => textOf(c).startsWith(['5-hour limit', 'Weekly limit', 'Chat size'][i] ?? '')))
      const width = bodyColumns < (surface === 'terminal' ? 66 : 44) ? undefined : '33%'
      expect([surface, bodyColumns, columns?.map(c => c.props.width)]).toEqual([surface, bodyColumns, [width, width, width]])
      const texts = (columns ?? []).map(textOf)
      expect(texts[0]).toMatch(/^5-hour limit.*Today.*Agent time/)
      expect(texts[1]).toMatch(/^Weekly limit.*7 days.*Subagents/)
      expect(texts[2]).toMatch(/^Chat size.*Est\. cost.*Tokens/)
      await ui.unmount()
    }
  }

  // A long conversation and a full limit warn; a limit that has reset has no figure.
  context = { window: 500_000, tokens: 300_000, percent: 60 }
  await clock.advance(10 * 3_600_000)
  now = await all()
  expect(now).toEqual(expect.arrayContaining(['60%', 'getting long', 'Weekly limit', 'resets Mon']))
  expect(now).toEqual(expect.arrayContaining(['5-hour limit', '–', 'has reset']))
  expect(now).not.toContain('76%')

  // The next day the same session counts again, and only what it spent since.
  await clock.advance(5 * 3_600_000)
  usd = 3
  await $.turn.start({ text: 'c', turnId: '2' })
  await $.turn.complete({ ...done, turnId: '2', durationMs: 1, usage: usage(1) })
  expect(await all()).toEqual(expect.arrayContaining(['Today', '$1.00', '1 chat', '7 days', '$3.00', '2 chats']))

  // Every part can be turned off and on again.
  const parts = {
    limits: /limit$/, size: /^Chat size$/, cost: /^Est\. cost$/, today: /^(?:Today|7 days)$/, tokens: /^Tokens$/, time: /^Agent time$/,
    agents: /^Subagents$/, sources: /^(?:Looked up|Changed)$/,
  }
  for (const [id, label] of Object.entries(parts)) {
    expect([id, (await all()).some(t => label.test(t))]).toEqual([id, true])
    for (const isOff of [true, false]) {
      await press('choose')
      await press(`part-${id}`)
      const ui = await $.ui.mount({ ...BAR, surface: 'desktop' })
      expect((await ui.find({ key: `part-${id}` }))?.props.label).toMatch(isOff ? /: off$/ : /: on$/)
      await ui.unmount()
      await press('done')
      expect([id, isOff, (await all()).some(t => label.test(t))]).toEqual([id, isOff, !isOff])
    }
  }

  // With Today off nothing is added to the daily totals, also not later.
  const flip = async (...ids: string[]) => {
    await press('choose')
    for (const id of ids) await press(`part-${id}`)
    await press('done')
  }
  await flip('today')
  usd = 10
  await $.turn.start({ text: 'd', turnId: '3' })
  await $.turn.complete({ ...done, turnId: '3', durationMs: 1, usage: usage(1) })
  await flip('today')
  await $.turn.start({ text: 'e', turnId: '4' })
  await $.turn.complete({ ...done, turnId: '4', durationMs: 1, usage: usage(1) })
  expect(await all()).toEqual(expect.arrayContaining(['Today', '$1.00', '1 chat', '7 days', '$3.00', '2 chats']))

  // With everything off the buttons stay, so that a person can turn parts on again.
  await flip('limits', 'size', 'cost', 'today', 'tokens', 'time', 'agents', 'sources', 'callers', 'tests')
  expect((await all()).filter(t => t !== 'Minimize' && t !== 'Choose')).toEqual([])
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...BAR, surface })
    expect((await ui.findAll({ type: 'Button' })).map(b => b.props.label)).toEqual(['Choose', 'Minimize'])
    await ui.press({ key: 'choose' })
    await ui.unmount()
    const list = await $.ui.mount({ ...BAR, surface })
    expect((await list.findAll({ type: 'Button' })).length).toBe(surface === 'desktop' ? 12 : 11)
    await list.press({ key: 'done' })
    await list.unmount()
  }
})

test('turns, agents and the button, on every surface', async ($, on) => {
  let usd = 1
  mock.clock(on, { now: 1_798_000_000_000 })
  world(on, () => ({ cost: { usd } }), () => [])
  on('tool.call', () => ({ result: { stdout: '', stderr: '', interrupted: false } as never }))

  const see = async (text: RegExp, surface: (typeof SURFACES)[number] = 'desktop') => {
    const ui = await $.ui.mount({ ...BAR, surface })
    const found = await ui.find({ type: 'Text', text })
    await ui.unmount()
    return found?.text
  }

  // $1 was spent before the add-on counted anything: it is in the total, not in a turn.
  expect(await see(/turns$/)).toBe('0 turns')
  await $.turn.start({ text: 'a', turnId: '1' })
  usd = 1.5
  await $.turn.complete({ ...done, turnId: 'x', agentId: 'one', durationMs: 5_000, usage: usage(100) })
  await $.turn.complete({ ...done, turnId: '1', durationMs: 10_000, usage: usage(150) })
  expect(await see(/^\$1/)).toBe('$1.50')
  expect(await see(/^last/)).toBe('last $0.50')
  expect(await see(/^1.0K$/)).toBe('1.0K')
  expect(await see(/1 turn$/)).toBe('1 turn')
  expect(await see(/^15s$/)).toBe('15s')

  // An agent that ends after its turn adds to that turn.
  usd = 1.7
  await $.turn.complete({ ...done, turnId: 'y', agentId: 'two', durationMs: 1_000 })
  expect(await see(/^last/)).toBe('last $0.70')

  expect(await see(/Tests/)).toBeUndefined()
  expect(await see(/Callers/)).toBeUndefined()
  await $.tool.call({ tool: 'Bash', command: 'npm test' })
  expect(await see(/Passed/)).toBe('Passed')
  await $.tool.call({ tool: 'Write', file_path: '/r/README.md', content: '' })
  expect(await see(/Passed/)).toBe('Passed')
  await $.tool.call({ tool: 'Write', file_path: '/r/a.ts', content: '' })
  expect(await see(/Stale/)).toBe('Stale')

  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...BAR, surface })
    expect((await ui.find({ key: 'fold' }))?.props.label).toBe('Minimize')
    await ui.press({ key: 'fold' })
    await ui.unmount()
    const folded = await $.ui.mount({ ...BAR, surface })
    expect((await folded.find({ key: 'fold' }))?.props.label).toBe('Details')
    expect(await folded.find({ type: 'Text', text: /^Est\. cost \$1\.70 · Today \$0\.70 · 7 days \$0\.70 · Tokens 1\.0K · Agent time 16s · Subagents 2$/ })).toBeDefined()
    await folded.press({ key: 'fold' })
    await folded.unmount()
  }
})

test('snow falls behind the bar in the desktop app, rests when nobody looks, and can be turned off', async ($, on) => {
  mock.clock(on, { now: 1_798_000_000_000 })
  world(on, () => ({ cost: { usd: 0 } }), () => [])
  const ui = await $.ui.mount({ ...BAR, surface: 'desktop' })
  const flakes = async () => (await ui.findAll({ type: 'Box', in: 'snow' })).filter(b => b.props.position === 'absolute').map(b => Number(b.props.top))
  // A Claude Code that refuses the flakes has nothing to test here: that is why the bar asks for the version.
  const first = await ui.resize({ columns: 90, rows: 4 }).then(flakes).catch(error => {
    if (/must be an integer/.test(String(error))) return null
    throw error
  })
  if (!first) return
  expect(first.length).toBe(18)
  await ui.advance(1_000)
  const next = await flakes()
  expect(next).not.toEqual(first)
  expect(next.every(top => top >= -1 && top <= 4)).toBe(true)
  await ui.setMotionReduced(true)
  await ui.advance(1_000)
  expect(await flakes()).toEqual(next)
  await ui.setMotionReduced(false)
  await ui.setWindowFocused(false)
  await ui.advance(1_000)
  expect(await flakes()).toEqual(next)

  await ui.press({ key: 'choose' })
  await ui.press({ key: 'part-snow' })
  await ui.press({ key: 'done' })
  expect(await ui.find({ type: 'Client' })).toBeUndefined()
  await ui.unmount()
})

test('the last known limits show in a session that is opened again, before the first reply', async ($, on) => {
  const start = new Date(2026, 11, 21, 12).getTime()
  const clock = mock.clock(on, { now: start })
  let rateLimits: { kind: string; percentUsed: number; resetsAt: string }[] = []
  world(on, () => ({ rateLimits, cost: { usd: 0 } }), () => [])
  const see = async (text: RegExp) => {
    const ui = await $.ui.mount({ ...BAR, surface: 'desktop' })
    const found = (await ui.findAll({ type: 'Text' })).map(t => t.text).filter(t => text.test(t))
    await ui.unmount()
    return found
  }
  expect(await see(/limit|%/)).toEqual([])
  rateLimits = [
    { kind: 'five_hour', percentUsed: 83, resetsAt: new Date(2026, 11, 21, 15).toISOString() },
    { kind: 'seven_day', percentUsed: 24, resetsAt: new Date(2026, 11, 28, 9).toISOString() },
  ]
  await $.session.measure({ changed: ['rateLimits'], context: { window: 500_000 }, rateLimits } as never)
  rateLimits = []
  await $.session.measure({ changed: ['context'], context: { window: 500_000 }, rateLimits } as never)
  expect(await see(/limit|%/)).toEqual(['5-hour limit', '83%', 'Weekly limit', '24%'])
  await clock.advance(4 * 3_600_000)
  expect(await see(/limit|%|–|has reset/)).toEqual(['5-hour limit', '–', 'has reset', 'Weekly limit', '24%'])
})

test('the snow lies on no button, since it catches the clicks in the desktop app', async ($, on) => {
  mock.clock(on, { now: 1_798_000_000_000 })
  world(on, () => ({ cost: { usd: 0 } }), () => [])
  const ui = await $.ui.mount({ ...BAR, surface: 'desktop' })
  const under = async () => {
    const boxes = (await ui.findAll({ type: 'Box' })).map(b => JSON.stringify(b.children))
    // The smallest Box around the snow and what it lies on: the one that holds the snow's own Box and something else.
    return boxes.filter(b => b.includes('"Client"') && b.includes('Est. cost')).sort((a, b) => a.length - b.length)[0]
  }
  expect(await under()).toBeDefined()
  expect(await under()).not.toContain('"Button"')
  await ui.press({ key: 'choose' })
  expect(await ui.find({ type: 'Client' })).toBeUndefined()
  await ui.press({ key: 'done' })
  await ui.press({ key: 'fold' })
  expect(await ui.find({ type: 'Client' })).toBeUndefined()
  await ui.unmount()
})

test('there is no snow and no switch for it in a terminal or in an older Claude Code', async ($, on) => {
  let version = ''
  mock.clock(on, { now: 1_798_000_000_000 })
  world(on, () => ({ cost: { usd: 0 } }), () => [], undefined, () => version)
  for (const [surface, release] of [['terminal', '2.1.354'], ['desktop', '2.1.300'], ['desktop', '2.2.0']] as const) {
    version = release
    const other = await $.ui.mount({ ...BAR, surface })
    await other.press({ key: 'choose' })
    expect([release, (await other.find({ key: 'part-snow' })) !== undefined]).toEqual([release, release === '2.2.0'])
    await other.press({ key: 'done' })
    await other.unmount()
  }
})
