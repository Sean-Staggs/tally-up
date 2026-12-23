import { atom, read, update } from 'claude-code'
import type { EngineInterface, ModelUsage, Register, RenderElement, SessionRateLimit } from 'claude-code'

import type { TallySession, TallyWork } from '../types'
import { codeNow, functions, missing, openCallers, recheck, repoTop } from './code'
import type { Functions } from './code'
import { addToToday, dayOf, totals } from './days'
import type { Day } from './days'
import { isChange, learn, plus, sourceOf, top } from './sources'
import { count, isCode, money, testResult, testRun, time, when } from './text'

const EMPTY: TallySession = {
  turns: 0, tokens: 0, ms: 0, mark: 0, lastCost: 0,
  tests: null, gone: [], callers: { count: 0, first: [] },
}
// Kept with the conversation (`lasts`), so a resumed session goes on from its own figures and /clear starts at zero.
const session = atom({ plugin: 'tally-up', key: 'session' } as const, EMPTY)
// Apart from `session`, so that a session saved by version 0.1 still opens.
const NO_WORK: TallyWork = { agents: {}, looked: {}, changed: {}, names: {}, logged: null, day: '' }
const work = atom({ plugin: 'tally-up', key: 'work' } as const, NO_WORK)
const measured = atom({ plugin: 'tally-up', key: 'measured' } as const, 0)
const isChoosing = atom({ plugin: 'tally-up', key: 'isChoosing' } as const, false)

/** Every part a person can turn on or off. */
const PARTS = {
  limits: 'Plan limits',
  size: 'Chat size',
  cost: 'Cost',
  today: 'Today and last 7 days',
  tokens: 'Tokens',
  time: 'Agent time',
  agents: 'Subagents',
  sources: 'Looked up and changed',
  callers: 'Callers open',
  tests: 'Tests',
  snow: 'Falling snow',
}
type Part = keyof typeof PARTS
const turnedOff = async ($: EngineInterface) => ((await $.store.get('off')) ?? []) as Part[]

/** The columns of switches; the last one holds the parts of the bar's last line. */
const SWITCHES: Part[][] = [['limits', 'size', 'snow'], ['cost', 'today'], ['tokens', 'time', 'agents'], ['sources', 'callers', 'tests']]

const LIMITS: Record<string, string> = { five_hour: '5-hour limit', seven_day: 'Weekly limit', spend_limit: 'Spend limit' }

type Tone = 'success' | 'error' | 'warning'
/** One figure; `level` draws a meter. The columns: 0 the 5-hour limit and today, 1 the week, 2 this chat; without one it goes in the last line. */
type Line = { id: Part; column?: 0 | 1 | 2; label: string; value: string; note?: string; level?: number; tone?: Tone }

const cost = async ($: EngineInterface) => (await $.session.usage()).cost?.usd
const sum = (u?: ModelUsage) =>
  u ? u.input_tokens + u.output_tokens + u.cache_read_input_tokens + u.cache_creation_input_tokens : 0

export const register: Register = on => {
  let isTurnRunning = false
  // The functions there were before Claude's first possible change since the last check.
  let before: Promise<Functions | null> | undefined
  let isTouched = false

  on('session.start', async ($, e, next) => {
    const { tests } = await read($, session)
    const checked = await recheck($, tests)
    if (checked !== tests) await update($, session, s => ({ ...s, tests: checked }), { lasts: 'transcript' })
    return next(e)
  })

  on('session.measure', async ($, e, next) => {
    await update($, measured, n => n + 1)
    // Claude Code forgets the limits when a session is opened again, until Claude's first reply. They belong to the plan, not to a session.
    if (e.rateLimits?.length) await $.store.set('limits', e.rateLimits)
    return next(e)
  })

  on('turn.start', async ($, e, next) => {
    const { agentId } = e
    if (agentId !== undefined) {
      await update($, work, w => ({ ...w, agents: { ...w.agents, [agentId]: w.agents[agentId] ?? 0 } }), { lasts: 'transcript' })
    } else {
      isTurnRunning = true
      const usd = (await cost($)) ?? 0
      // What was spent before Tally Up first looked belongs to no day.
      await update($, work, w => ({ ...w, logged: w.logged ?? usd }), { lasts: 'transcript' })
      await update($, session, s => {
        // What agents in the background spent since the last turn ended belongs to that turn.
        const late = s.turns > 0 && usd > s.mark ? usd - s.mark : 0
        return { ...s, lastCost: s.lastCost + late, mark: usd }
      }, { lasts: 'transcript' })
    }
    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    const isMain = e.agentId === undefined
    if (isMain) isTurnRunning = false
    const usd = (await cost($)) ?? 0
    const { gone, tests } = await read($, session)

    // While a turn runs its work is half done, so an agent's end inside it checks nothing.
    let checked: Partial<TallySession> = {}
    if (!isTurnRunning) {
      const was = await before
      const now = (was && isTouched) || gone.length > 0 ? await functions($) : null
      if (now) {
        const lost = missing([...gone, ...(was?.top === now.top ? was.list : [])], now)
        checked = await openCallers($, now.top, lost)
      }
      before = undefined
      isTouched = false
      checked.tests = await recheck($, tests)
    }

    await update($, session, s => {
      const spent = isTurnRunning ? 0 : Math.max(0, usd - s.mark)
      return {
        ...s,
        ...checked,
        turns: s.turns + (isMain ? 1 : 0),
        tokens: s.tokens + sum(e.usage),
        ms: s.ms + e.durationMs,
        lastCost: isMain ? spent : s.lastCost + spent,
        mark: isTurnRunning ? s.mark : usd,
      }
    }, { lasts: 'transcript' })

    const { agentId } = e
    const agentCost = agentId === undefined ? 0 : ((await $.agent.list()).find(a => a.id === agentId)?.cost?.usd ?? 0)
    const now = await $.clock.now()
    let more = { sessions: 0, usd: 0 }
    await update($, work, w => {
      more = { sessions: w.day === dayOf(now) ? 0 : 1, usd: Math.max(0, usd - (w.logged ?? usd)) }
      return {
        ...w,
        logged: usd,
        day: dayOf(now),
        agents: agentId === undefined ? w.agents : { ...w.agents, [agentId]: Math.max(w.agents[agentId] ?? 0, agentCost) },
      }
    }, { lasts: 'transcript' })
    if (!(await turnedOff($)).includes('today')) await addToToday($, now, more)
    return next(e)
  })

  on('tool.call', async ($, e, next) => {
    const tool = String(e.tool)
    if (tool.startsWith('mcp__') || tool === 'WebSearch' || tool === 'WebFetch') {
      const ran = await next(e)
      if (ran.deny !== undefined || ran.isError) return ran
      const kind = isChange(tool) && !ran.isReadOnly ? 'changed' : 'looked'
      await update($, work, w => {
        const names = learn(tool, w.names)
        const source = sourceOf(tool, names)
        return source === null ? w : { ...w, names, [kind]: plus(w[kind], source) }
      }, { lasts: 'transcript' })
      return ran
    }
    const isShell = tool === 'Bash' || tool === 'PowerShell'
    if (!isShell && !['Edit', 'Write', 'NotebookEdit'].includes(tool)) return next(e)

    before ??= functions($)
    await before
    const ran = await next(e)
    if (ran.deny !== undefined) return ran
    if (!ran.isReadOnly) isTouched = true
    const input = e as { command?: string; file_path?: string; notebook_path?: string }

    if (!isShell) {
      const file = (input.file_path ?? input.notebook_path ?? '').replace(/\\/g, '/')
      const top = ((await repoTop($)) ?? (await $.session.root())).replace(/\\/g, '/')
      if (!ran.isError && isCode(file) && file.startsWith(`${top}/`)) {
        await update($, session, s => (s.tests ? { ...s, tests: { ...s.tests, isStale: true } } : s), { lasts: 'transcript' })
      }
      return ran
    }

    const run = testRun(input.command ?? '')
    const result = ran.result as { interrupted?: boolean; backgroundTaskId?: string } | undefined
    // A run in the background has no result yet.
    if (run === null || result?.interrupted || result?.backgroundTaskId) return ran
    const passed = testResult(run, ran.isError === true, ran.text ?? '')
    if (passed !== null) {
      const tests = { passed, isStale: false, code: await codeNow($) }
      await update($, session, s => ({ ...s, tests }), { lasts: 'transcript' })
    }
    return ran
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e)
    const { Box, Button, Text } = $.ui.resolve(e)
    const off = await turnedOff($)
    const isTerminal = e.surface === 'terminal'
    // A small button without a frame. Claude Code 2.1.300 refuses a Box in a Button, so there it is a normal one.
    const small = (key: string, label: string, onPress: () => Promise<unknown>, draw: () => RenderElement) => {
      try {
        return <Button key={key} label={label} plain onPress={onPress}>{draw()}</Button>
      } catch {
        return <Button key={key} label={label} onPress={onPress} />
      }
    }
    const link = (key: string, label: string, onPress: () => Promise<unknown>) =>
      small(key, label, onPress, () => <Box height={1} alignItems="center"><Text size="footnote" color="suggestion">{label}</Text></Box>)
    // Only the desktop app draws snow: in a terminal, a flake between two words looks like a part of the text.
    // Older versions show an error for a flake between two characters. 2.1.300 does; 2.1.354 is the first one tested that does not.
    const { base = '' } = await $.session.version()
    const canSnow = base.localeCompare('2.1.354', 'en', { numeric: true }) >= 0
    const Client = e.surface === 'desktop' && canSnow ? $.ui.resolve(e).Client : undefined
    // The desktop app lays the snow over what stands beside it, where it also catches clicks: never put a button on it.
    // A Box that holds an absolute one comes to the front if it is drawn later, so the empty one keeps the text on top.
    const onSnow = (figures: RenderElement) =>
      !Client || off.includes('snow') ? figures : (
        <Box flexGrow={1} flexShrink={1} minWidth={0}>
          <Box position="absolute" top={0} bottom={0} left={0} right={0}><Client key="snow" module="./snow.tsx" props={null} width="100%" height="100%" /></Box>
          <Box flexGrow={1} flexShrink={1} minWidth={0}>
            <Box position="absolute" />
            {figures}
          </Box>
        </Box>
      )

    if (await read($, isChoosing)) {
      const flip = async (id: Part) => {
        const was = await turnedOff($)
        await $.store.set('off', was.includes(id) ? was.filter(o => o !== id) : [...was, id])
        $.ui.invalidate('ui.render')
      }
      return (
        <Box columnGap={3} alignItems="flex-start">
          <Box flexGrow={1} flexShrink={1} flexWrap="wrap" columnGap={3} justifyContent="space-between">
            {SWITCHES.map(ids => (
              <Box key={ids[0]} flexDirection="column">
                {ids.filter(id => id !== 'snow' || Client).map(id => {
                  const isOn = !off.includes(id)
                  return small(`part-${id}`, `${PARTS[id]}: ${isOn ? 'on' : 'off'}`, () => flip(id), () => (
                    <Box height={1} alignItems="center">
                      <Box width={2} flexShrink={0}><Text size="footnote" color={isOn ? 'success' : undefined} dimColor={!isOn}>{isOn ? '☑' : '☐'}</Text></Box>
                      <Text size="footnote" dimColor={!isOn}>{PARTS[id]}</Text>
                    </Box>
                  ))
                })}
              </Box>
            ))}
          </Box>
          <Box flexShrink={0}>{link('done', 'Done', () => update($, isChoosing, () => false))}</Box>
        </Box>
      )
    }

    await read($, measured)
    const s = await read($, session)
    const w = await read($, work)
    const usage = await $.session.usage()
    const now = await $.clock.now()
    const usd = usage.cost?.usd
    const isMinimized = (await $.store.get('isMinimized')) === true
    const fold = async () => {
      await $.store.set('isMinimized', !isMinimized)
      $.ui.invalidate('ui.render')
    }

    const lines: Line[] = []
    const some = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

    const limits = usage.rateLimits.length > 0 ? usage.rateLimits : (((await $.store.get('limits')) ?? []) as SessionRateLimit[])
    for (const kind of Object.keys(LIMITS)) {
      const limit = limits.find(l => l.kind === kind)
      if (!limit) continue
      const label = LIMITS[kind] ?? kind
      const column = kind === 'seven_day' ? 1 : 0
      // A limit that has reset since the last reading has no known figure until Claude's next reply.
      if (limit.resetsAt && Date.parse(limit.resetsAt) <= now) {
        lines.push({ id: 'limits', column, label, value: '–', level: 0, note: 'has reset' })
        continue
      }
      lines.push({
        id: 'limits', column, label, value: `${Math.round(limit.percentUsed)}%`, level: limit.percentUsed,
        note: limit.resetsAt && `resets ${when(limit.resetsAt, now)}`,
        tone: limit.percentUsed >= 95 ? 'error' : limit.percentUsed >= 80 ? 'warning' : undefined,
      })
    }

    const { percent } = usage.context
    if (percent !== undefined) {
      const isLong = percent >= 50
      lines.push({
        id: 'size', column: 2, label: 'Chat size', value: `${percent}%`, level: percent,
        note: isLong ? 'getting long' : undefined, tone: isLong ? 'warning' : undefined,
      })
    }

    if (usd !== undefined) {
      lines.push({ id: 'cost', column: 2, label: 'Est. cost', value: money(usd), note: s.turns > 0 ? `last ${money(s.lastCost)}` : undefined })
    }
    const { today, week } = await totals($, now)
    if (week.sessions > 0) {
      const day = (column: 0 | 1, label: string, d: Day) => lines.push({ id: 'today', column, label, value: money(d.usd), note: some(d.sessions, 'chat') })
      day(0, 'Today', today)
      day(1, '7 days', week)
    }

    lines.push({ id: 'tokens', column: 2, label: 'Tokens', value: count(s.tokens), note: some(s.turns, 'turn') })
    lines.push({ id: 'time', column: 0, label: 'Agent time', value: time(s.ms) })
    const agents = Object.values(w.agents)
    if (agents.length > 0) {
      const working = (await $.agent.list()).filter(a => a.status === 'running').length
      const spent = agents.reduce((a, b) => a + b, 0)
      const share = usd && spent > 0 ? `${Math.min(100, Math.round((100 * spent) / usd))}% of cost` : undefined
      lines.push({ id: 'agents', column: 1, label: 'Subagents', value: String(agents.length), note: working > 0 ? `${working} working` : share })
    }

    const looked = top(w.looked)
    if (looked) lines.push({ id: 'sources', label: 'Looked up', value: looked })
    const changed = top(w.changed)
    if (changed) lines.push({ id: 'sources', label: 'Changed', value: changed })
    if (s.callers.count > 0) {
      lines.push({ id: 'callers', label: 'Callers open', value: String(s.callers.count), note: s.callers.first.join(', '), tone: 'warning' })
    }
    if (s.tests) {
      const value = s.tests.isStale ? 'Stale' : s.tests.passed ? 'Passed' : 'Failed'
      const tone = value === 'Passed' ? 'success' : value === 'Failed' ? 'error' : 'warning'
      lines.push({ id: 'tests', label: 'Tests', value, tone })
    }

    const shown = lines.filter(l => !off.includes(l.id))
    if (isMinimized) {
      const isAlert = (l: Line) => l.tone === 'warning' || l.tone === 'error'
      return (
        <Box columnGap={3} alignItems="center">
          <Box flexGrow={1} flexShrink={1} minWidth={0} columnGap={2}>
            {shown.filter(isAlert).map(l => (
              <Box key={l.label} flexShrink={0}><Text size="footnote" color={l.tone}>{`${l.label} ${l.value}`}</Text></Box>
            ))}
            <Text size="footnote" dimColor wrap="truncate-end">{shown.filter(l => !isAlert(l)).map(l => `${l.label} ${l.value}`).join(' · ')}</Text>
          </Box>
          <Box flexShrink={0}>{link('fold', 'Details', fold)}</Box>
        </Box>
      )
    }

    const hasNotes = e.props.bodyColumns >= (isTerminal ? 110 : 76)
    // Each column is a third wide, whatever it holds. A narrow window lets them flow.
    const isNarrow = e.props.bodyColumns < (isTerminal ? 66 : 44)
    const meter = (l: Line, width: number | undefined, height: number) =>
      l.level !== undefined && (
        <Box width={width} height={height} backgroundColor={isTerminal ? 'userMessageBackground' : 'promptBorder'}>
          <Box width={`${Math.min(100, Math.round(l.level))}%`} height={height} backgroundColor={l.tone ?? 'suggestion'} />
        </Box>
      )
    const figure = (l: Line) => (
      <Box key={l.label} flexDirection="column">
        <Box height={1} columnGap={1} alignItems="center">
          <Box flexShrink={0}><Text size="footnote" dimColor>{l.label}</Text></Box>
          {isTerminal && meter(l, 4, 1)}
          <Box flexShrink={0}><Text size="footnote" weight="semibold" tabular color={l.tone}>{l.value}</Text></Box>
          {hasNotes && l.note && (
            <Box flexGrow={1} flexShrink={1} minWidth={0} justifyContent={l.level === undefined ? 'flex-start' : 'flex-end'}>
              <Text size="footnote" dimColor wrap="truncate-end">{l.note}</Text>
            </Box>
          )}
        </Box>
        {!isTerminal && meter(l, undefined, 0.25)}
      </Box>
    )
    const columns = [0, 1, 2].map(n => shown.filter(l => l.column === n)).filter(c => c.length > 0)
    const hasMeter = (c: Line[]) => c.some(l => l.level !== undefined)
    // A column without a meter keeps its place free, so that the lines below stay level with the other columns.
    const isLevel = isNarrow || !columns.some(hasMeter)
    const last = shown.filter(l => l.column === undefined)
    return (
      <Box flexDirection="column" rowGap={isTerminal ? 0 : 0.6}>
        {onSnow(
          <Box flexGrow={1} flexShrink={1} minWidth={0} columnGap={3} flexWrap={isNarrow ? 'wrap' : 'nowrap'}>
            {columns.map(c => (
              <Box key={c[0]?.id} width={isNarrow ? undefined : '33%'} flexShrink={1} minWidth={0} flexDirection="column" rowGap={isTerminal ? 0 : 0.4}>
                {!isLevel && !hasMeter(c) && <Box height={isTerminal ? 1 : 1.25} />}
                {c.map(figure)}
              </Box>
            ))}
          </Box>,
        )}
        <Box columnGap={3} alignItems="flex-end">
          <Box flexGrow={1} flexShrink={1} minWidth={0} flexWrap="wrap" columnGap={3}>
            {last.map(l => (
              <Box key={l.label} columnGap={1} minHeight={1} alignItems="center">
                <Text size="footnote" dimColor>{l.label}</Text>
                <Text size="footnote" color={l.tone}>{l.value}</Text>
                {l.note && <Text size="footnote" dimColor wrap="truncate-end">{l.note}</Text>}
              </Box>
            ))}
          </Box>
          <Box flexShrink={0} columnGap={2}>
            {link('choose', 'Choose', () => update($, isChoosing, () => true))}
            {link('fold', 'Minimize', fold)}
          </Box>
        </Box>
      </Box>
    )
  })
}
