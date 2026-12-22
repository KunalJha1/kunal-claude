import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Activity, Server } from '../types'
import { TICK_MS, activity, isUnder, parseCwds, parseListeners } from './activity'
import { cells, formatTokens, hasBackgroundWork, keepTogether, splitHint, tipColor } from './meter'

// Counts measurements, so the line redraws when the context or cost moves.
const measured = atom({ plugin: 'atc-footer', key: 'measured' } as const, 0)
// The spinner's frame, moved on a timer only while Claude works.
const tick = atom({ plugin: 'atc-footer', key: 'tick' } as const, 0)
const state = atom({ plugin: 'atc-footer', key: 'activity' } as const, { status: 'idle' } as Activity, {
  shape: 'activity-1',
})
// Servers listening from inside this project's folder.
const servers = atom({ plugin: 'atc-footer', key: 'servers' } as const, [] as Server[], { shape: 'servers-1' })

const DONE = 'done'
const SERVER_POLL_MS = 20_000

let spinning: { cancel: () => void } | undefined
let polling: { cancel: () => void } | undefined

const spin = ($: EngineInterface, isOn: boolean) => {
  if (isOn && !spinning) spinning = $.clock.every(TICK_MS, () => void update($, tick, n => n + 1))
  if (!isOn && spinning) {
    spinning.cancel()
    spinning = undefined
  }
}

/** Finds the processes listening on TCP whose working folder is inside this project. */
const scanServers = async ($: EngineInterface) => {
  const root = await $.session.root().catch(() => undefined)
  if (!root) return
  const listening = await $.process
    .run(['lsof', '-nP', '-iTCP', '-sTCP:LISTEN', '-Fpcn'])
    .catch(() => undefined)
  const all = listening ? parseListeners(listening.stdout) : []
  const pids = [...new Set(all.map(s => s.pid))]
  if (pids.length === 0) return void (await update($, servers, () => []))
  const cwd = await $.process.run(['lsof', '-a', '-d', 'cwd', '-p', pids.join(','), '-Fpn']).catch(() => undefined)
  const cwds = parseCwds(cwd?.stdout ?? '')
  await update($, servers, () => all.filter(s => isUnder(cwds.get(s.pid) ?? '', root)))
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.tool.register({
      name: DONE,
      description:
        "Mark the person's task finished. Call it once, as the very last thing, when everything they asked for is done (shipped, merged or handed over) and nothing you started is still running. Don't call it for a progress update, a question, or when you're waiting on them.",
      isDeferred: false,
      inputSchema: {
        type: 'object',
        properties: { summary: { type: 'string', description: 'What got done, in under ten words' } },
        required: ['summary'],
      },
    })
    await $.command.register({
      name: 'servers',
      description: "List the servers running from this project's folder, or stop them",
      argumentHint: '[kill [port]]',
    })
    polling?.cancel()
    polling = $.clock.every(SERVER_POLL_MS, () => void scanServers($))
    void scanServers($)

    return next(e)
  })

  on('session.state', async ($, e, next) => {
    const now = await $.clock.now()
    await update($, state, was => ({
      ...was,
      status: e.status,
      since: e.status === 'busy' ? (was.status === 'busy' ? was.since : now) : undefined,
    }))
    spin($, e.status === 'busy')

    return next(e)
  })

  // New work starts: the last task's tick comes off.
  on('prompt.submit', async ($, e, next) => {
    await update($, state, was => ({ ...was, doneAt: undefined, summary: undefined }))

    return next(e)
  })

  on('tool.run', { tool: `mcp__atc-footer__${DONE}` }, async ($, e) => {
    const summary = String((e as { summary?: unknown }).summary ?? '').trim() || 'Finished'
    const at = await $.clock.now()
    await update($, state, was => ({ ...was, doneAt: at, summary }))
    const root = await $.session.root().catch(() => '')
    void $.ui.notify(summary, { title: `${root.split('/').pop() || 'Claude'}: done` }).catch(() => undefined)

    return { result: 'Marked done.' }
  })

  // A server Claude starts in the background shows up without waiting for the next poll.
  on('tool.call', { tool: 'Bash' }, async ($, e, next) => {
    const ran = await next(e)
    if ((e as { run_in_background?: boolean }).run_in_background) {
      $.clock.after(4000, () => void scanServers($))
    }

    return ran
  })

  on('command.run', { command: 'servers' }, async ($, e) => {
    await scanServers($)
    const list = await read($, servers)
    const [verb, port] = e.args.trim().split(/\s+/)
    if (verb === 'kill') {
      const doomed = port ? list.filter(s => String(s.port) === port) : list
      if (doomed.length === 0) {
        return { text: port ? `Nothing in this project listens on :${port}.` : 'No servers running from this project.' }
      }
      for (const pid of new Set(doomed.map(s => s.pid))) {
        await $.process.run(['kill', String(pid)]).catch(() => undefined)
      }
      $.clock.after(1500, () => void scanServers($))

      return { text: `Stopped ${doomed.map(s => `${s.command} :${s.port}`).join(', ')}.` }
    }
    if (list.length === 0) return { text: 'No servers running from this project.' }

    return {
      text: list.map(s => `:${s.port}  ${s.command} (pid ${s.pid})  http://localhost:${s.port}`).join('\n'),
    }
  })

  on('session.measure', async ($, e, next) => {
    await update($, measured, n => n + 1)

    return next(e)
  })

  on('ui.render', { component: 'PromptHint' }, async ($, e, next) => {
    if (e.surface !== 'terminal') {
      return next(e)
    }

    await read($, measured)
    const frame = await read($, tick)
    const now = await read($, state)
    const listening = await read($, servers)
    const { context, cost } = await $.session.usage()
    const tokens = context.tokens ?? 0
    const { mode, color, rest } = splitHint(e.props.hint)
    const { Box, Text } = $.ui.resolve(e)
    // The engine's own flag wins while a turn runs, so the spinner never lags the turn.
    const status = e.props.isWorking ? 'busy' : now.status
    const at = status === 'busy' && now.since !== undefined ? await $.clock.now() : 0
    const act = activity({ status, since: now.since, now: at, tick: frame, doneAt: now.doneAt })
    const ports = [...new Set(listening.map(s => s.port))]
    // Background work moves to the next line in a narrow pane, instead of being cut.
    const isKept = hasBackgroundWork(rest)
    const shown = isKept ? keepTogether(rest) : rest

    return (
      <Box flexDirection="column">
        <Text wrap={isKept ? 'wrap' : 'truncate-end'}>
          <Text color={act.color}>
            {act.glyph} {act.label}
          </Text>
          <Text dimColor> · </Text>
          {mode ? <Text color={color}>{mode}</Text> : null}
          {mode ? <Text dimColor> · </Text> : null}
          <Text color={tipColor(tokens / context.window)}>
            {formatTokens(tokens)}/{formatTokens(context.window)}{' '}
          </Text>
          {cells(tokens / context.window).map(cell => (
            <Text color={cell.color}>{cell.glyph}</Text>
          ))}
          <Text color="success"> ${(cost?.usd ?? 0).toFixed(2)}</Text>
          {ports.length > 0 ? <Text color="suggestion"> ⇄ {ports.map(p => `:${p}`).join(' ')}</Text> : null}
          {shown ? <Text dimColor> · {shown}</Text> : null}
        </Text>
      </Box>
    )
  })
}
