import type { EngineInterface } from 'claude-code'

// Totals per day for all sessions on this computer: two numbers a day, nothing about the work.
export type Day = { sessions: number; usd: number }
type Days = Record<string, Day>

const KEPT_DAYS = 7
const ZERO: Day = { sessions: 0, usd: 0 }
const add = (a: Day, b: Day): Day => ({ sessions: a.sessions + b.sessions, usd: a.usd + b.usd })

/** The local date, as 2026-12-21. */
export function dayOf(ms: number) {
  const d = new Date(ms)
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(n => String(n).padStart(2, '0')).join('-')
}

const kept = (days: Days, now: number) => {
  const d = new Date(now)
  const oldest = dayOf(new Date(d.getFullYear(), d.getMonth(), d.getDate() - KEPT_DAYS + 1).getTime())
  return Object.entries(days).filter(([day]) => day >= oldest)
}

export async function addToToday($: EngineInterface, now: number, more: Day) {
  // Other sessions write the same totals, so a write counts only if nobody else wrote in between.
  for (let tries = 0; tries < 10; tries++) {
    const held = await $.store.get('days', { isVersioned: true })
    // Claude Code 2.1.300 knows no versions: it answers the bare value, and nothing to a write.
    const hasVersion = typeof held?.version === 'number'
    const days = Object.fromEntries(kept(((hasVersion ? held.value : held) ?? {}) as Days, now))
    const today = dayOf(now)
    const next = { ...days, [today]: add(days[today] ?? ZERO, more) }
    if (!hasVersion) return $.store.set('days', next)
    if ((await $.store.set('days', next, { ifVersion: held.version })).isSet) return
  }
}

export async function totals($: EngineInterface, now: number): Promise<{ today: Day; week: Day }> {
  const days = kept(((await $.store.get('days')) ?? {}) as Days, now)
  return {
    today: days.find(([day]) => day === dayOf(now))?.[1] ?? ZERO,
    week: days.reduce((sum, [, day]) => add(sum, day), ZERO),
  }
}
