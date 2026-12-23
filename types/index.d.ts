export type TallyTests = {
  passed: boolean
  isStale: boolean
  /** The commit and the state of the changed files at the run; null outside git. */
  code: { head: string; files: string } | null
}

/** A function that is no longer defined anywhere, and the file it was in. */
export type TallyGone = { name: string; file: string }

export type TallySession = {
  turns: number
  tokens: number
  ms: number
  /** The session cost up to which turns have been charged. */
  mark: number
  lastCost: number
  tests: TallyTests | null
  gone: TallyGone[]
  callers: { count: number; first: string[] }
}

export type TallyWork = {
  /** What each subagent has cost so far in dollars, by its id. */
  agents: Record<string, number>
  /** Finished look-ups and changes, by connector ("Web" for web searches and pages). */
  looked: Record<string, number>
  changed: Record<string, number>
  /** The connectors recognized so far among those that go by an ID code. */
  names: Record<string, string>
  /** The session cost that the daily totals already know of; null before the first reading. */
  logged: number | null
  /** The last day on which this session was counted. */
  day: string
}

declare module 'claude-code' {
  interface PluginState {
    'tally-up': {
      session: TallySession
      work: TallyWork
      /** Goes up each time Claude Code has new usage figures, so that the bar is drawn again. */
      measured: number
      isChoosing: boolean
    }
  }
}
