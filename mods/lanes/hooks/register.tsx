import { atom, read, update } from 'claude-code'
import type { EngineInterface, Color, Register, RenderChildren } from 'claude-code'

import type { Agent, Mark, Run } from '../types'
import { EMPTY, FROZEN, NEW, STEPS, ago, demo, family, isLive, isWaiting, landingOf, laneOf, mergeAgents, nameOf, nudgeOf, prOf, quietOf, reportOf, stallsOf, stand, stepOf, tokens } from './model'
import type { Tone } from './model'

const PANE = 'lanes'
const run = atom({ plugin: 'lanes', key: 'run' } as const, EMPTY, { shape: 'run-2' })
const isDemo = atom({ plugin: 'lanes', key: 'isDemo' } as const, false)

const isSteering = atom({ plugin: 'lanes', key: 'isSteering' } as const, true)

// One colour a stage, so a glance tells lanes apart; the word is always beside it.
const STAGE = ['inactive', 'claude', 'warning', 'suggestion', 'permission', 'suggestion', 'success', 'success'] as const
const color = (s: { step: number; tone: Tone }): Color =>
  s.tone === 'done' ? 'success' : s.tone === 'warn' ? 'warning' : s.tone === 'bad' ? 'error' : STAGE[s.step]!
const file = (path: unknown) => String(path ?? '').split('/').slice(-2).join('/')
const isLane = (r: Run, a: Agent) => r.marks[a.id]?.issue !== undefined

const setMark = ($: EngineInterface, id: string, change: (m: Mark) => Mark) =>
  update($, run, r => ({ ...r, marks: { ...r.marks, [id]: change(r.marks[id] ?? NEW) } }))

const summary = (r: Run): string | undefined => {
  const live = r.agents.filter(isLive)
  if (live.length === 0) return undefined
  const lanes = live.filter(a => isLane(r, a))
  if (lanes.length === 0) return `${live.length} agent${live.length > 1 ? 's' : ''} running`
  return lanes.map(a => {
    const m = r.marks[a.id]!
    return `#${m.issue} ${stand(a, m, m.pr ? r.prs[m.pr] : undefined).word}`
  }).join(' · ')
}

let busy = false
let checkedPrs = 0
// Time asleep, or before this code loaded, is not silence.
let awake = 0
let ticked = 0

/** Raises each stall once a quiet spell: with the lane that can act on it, else with the main session. */
const steer = async ($: EngineInterface) => {
  if (!(await read($, isSteering))) return
  const r = await read($, run)
  for (const stall of stallsOf(r, awake)) {
    const { agent, tell } = stall
    const m = r.marks[agent.id]
    if (m?.nudged) continue
    await setMark($, agent.id, was => ({ ...was, nudged: r.now }))
    const text = nudgeOf(stall, m?.doing)
    const sent = tell ? await $.session.send({ to: { agentId: tell.id }, text }).catch(() => undefined) : undefined
    if (!sent?.isDelivered) void $.prompt.submit({ text: nudgeOf({ ...stall, tell: undefined }, m?.doing), wait: false }).catch(() => undefined)
    $.ui.toast(`${nameOf(agent.title)}: quiet for ${ago(stall.quiet)}, asked ${sent?.isDelivered ? (tell === agent ? 'it' : 'the agent above it') : 'the main session'} to check`)
  }
}

const refresh = async ($: EngineInterface) => {
  if (busy) return
  busy = true
  try {
    const now = await $.clock.now()
    if (now - ticked > 120_000) awake = now
    ticked = now
    const list = await $.agent.list()
    const before = await read($, run)
    if (list.length === 0 && before.agents.length === 0) return
    const fresh: Agent[] = list.map(a => ({ id: a.id, parent: a.parentId, title: a.description, type: a.type, status: a.status, start: a.startTime, tokens: a.tokenCount, usd: a.cost?.usd ?? 0 }))
    const agents = mergeAgents(before.agents, fresh, now)
    // Lanes started before this code loaded, or resumed, are known by their label.
    const missed = agents.filter(a => !a.parent && !isLane(before, a) && laneOf(a.title).issue !== undefined)
    if (missed.length > 0) {
      await update($, run, r => ({ ...r, marks: { ...r.marks, ...Object.fromEntries(missed.map(a => [a.id, { ...(r.marks[a.id] ?? NEW), ...laneOf(a.title) }])) } }))
    }
    const watched = [...new Set(Object.values(before.marks).flatMap(m => (m.pr ? [m.pr] : [])))].filter(n => !['merged', 'closed'].includes(before.prs[n]?.state ?? ''))
    const isMoving = agents.some(isLive) || watched.length > 0
    if (isMoving || JSON.stringify(agents) !== JSON.stringify(before.agents)) {
      await update($, run, r => ({ ...r, agents, now }))
    }
    await steer($)
    $.ui.status(summary(await read($, run)))
    if (watched.length === 0 || now - checkedPrs < 60_000) return
    checkedPrs = now
    for (const n of watched) {
      const got = await $.process.run(['gh', 'pr', 'view', String(n), '--json', 'state,statusCheckRollup']).catch(() => undefined)
      const pr = got?.exitCode === 0 ? prOf(got.stdout) : undefined
      if (!pr) continue
      // A run just started here may not have posted its status yet: GitHub's silence doesn't undo it.
      await update($, run, r => {
        const was = r.prs[n]
        const ci = pr.ci === 'none' && was?.ci === 'running' ? 'running' : pr.ci
        const state = pr.state === 'open' && was?.state === 'merging' ? 'merging' : pr.state
        return { ...r, prs: { ...r.prs, [n]: { ci, state } } }
      })
    }
  } finally {
    busy = false
  }
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({ name: 'lanes', description: "Show this terminal's agents, their steps and subagents (demo: a sample run; steer on|off: ask stuck agents to check themselves)", argumentHint: '[demo | steer on|off]' })
    $.clock.every(3000, () => void refresh($).catch(() => undefined))
    return next(e)
  })

  on('command.run', { command: 'lanes' }, async ($, e) => {
    const steering = String(e.args ?? '').trim().match(/^steer(?: (on|off))?$/)
    if (steering) {
      if (steering[1]) await update($, isSteering, () => steering[1] === 'on')
      return { text: (await read($, isSteering)) ? 'Steering is on: frozen agents are raised after 20 minutes, long waits after 90.' : 'Steering is off: the pane only shows quiet agents.' }
    }
    const wantsDemo = String(e.args ?? '').trim() === 'demo'
    await update($, isDemo, () => wantsDemo)
    await $.ui.open({ id: PANE, title: 'Lanes', columns: 68 })
    return { text: wantsDemo ? 'Lanes pane opened on a sample run. /lanes shows the real one.' : 'Lanes pane opened.' }
  })

  on('agent.spawn', async ($, e, next) => {
    const got = await next(e)
    const id = got.deny === undefined ? got.agentId : undefined
    if (id !== undefined) {
      const lane = e.parentAgentId === undefined ? laneOf(e.description ?? '', e.prompt) : {}
      await setMark($, id, m => ({ ...m, ...lane }))
      if (lane.issue !== undefined) {
        await update($, isDemo, () => false)
        void $.ui.open({ id: PANE, title: 'Lanes', columns: 68 })
      }
      void refresh($).catch(() => undefined)
    }
    return got
  })

  on('tool.call', async ($, e, next) => {
    const id = e.agentId
    if (id === undefined) {
      if (e.tool === 'Write' && e.file_path.endsWith('.dev/orchestrate/state.json')) {
        try {
          const s = JSON.parse(e.content) as { directive?: { focus?: string }; parked?: Run['parked'] }
          await update($, run, r => ({ ...r, focus: s.directive?.focus, parked: s.parked ?? [] }))
        } catch { /* a half-written state file says nothing */ }
      }
      const landing = e.tool === 'Bash' ? landingOf(e.command) : undefined
      if (landing) {
        checkedPrs = 0
        await update($, run, r => {
          const was = r.prs[landing.pr] ?? { ci: 'none' as const, state: 'open' as const }
          return { ...r, prs: { ...r.prs, [landing.pr]: landing.does === 'ci' ? { ...was, ci: 'running' } : { ...was, state: 'merging' } } }
        })
      }
      const ran = await next(e)
      if (landing?.does === 'merge' && (ran.deny !== undefined || ran.isError)) {
        await update($, run, r => ({ ...r, prs: { ...r.prs, [landing.pr]: { ...r.prs[landing.pr]!, state: 'open' } } }))
      }
      return ran
    }

    let step: number | undefined
    let doing = String(e.tool)
    if (e.tool === 'Bash') {
      step = stepOf(e.command)
      doing = e.description ?? e.command.split('\n')[0]!
    } else if (e.tool === 'Edit' || e.tool === 'Write') {
      step = 1
      doing = `Editing ${file(e.file_path)}`
    } else if (e.tool === 'Read') doing = `Reading ${file(e.file_path)}`
    else if (e.tool === 'Skill') {
      step = /code-review/.test(e.skill) ? 4 : undefined
      doing = `Running /${e.skill}`
    } else if (e.tool === 'Agent') doing = `Starting a subagent: ${e.description}`
    // Once a lane has its PR, edits and tests are review or CI fixes: the step stays.
    const at = await $.clock.now()
    const touched = e.tool === 'Edit' || e.tool === 'Write' ? e.file_path : undefined
    await setMark($, id, m => ({
      ...m, at, calls: m.calls + 1, isResting: false, nudged: undefined,
      files: touched && !m.files.includes(touched) ? [...m.files, touched] : m.files,
      recent: m.doing && m.doing !== doing ? [m.doing, ...m.recent].slice(0, 2) : m.recent,
      doing, step: step === undefined ? m.step : m.pr || m.step >= 3 ? Math.max(m.step, step) : step,
    }))
    const ran = await next(e)
    const ended = await $.clock.now()
    await setMark($, id, m => ({ ...m, at: ended }))
    if (step === 3 && ran.deny === undefined && !ran.isError) {
      const pr = JSON.stringify(ran.result ?? '').match(/\/pull\/(\d+)/)
      if (pr) await setMark($, id, m => ({ ...m, pr: Number(pr[1]) }))
    }
    return ran
  })

  on('turn.complete', async ($, e, next) => {
    if (e.agentId !== undefined) {
      const said = reportOf(e.answer)
      await setMark($, e.agentId, m => ({ ...m, ...said, isResting: true }))
    }
    return next(e)
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Button, Text } = $.ui.resolve(e)
    const sample = await read($, isDemo)
    const r = sample ? demo(1_800_000_000_000) : await read($, run)
    const wide = Math.max(24, e.props.bodyColumns)
    const prFor = (m?: Mark) => (m?.pr ? r.prs[m.pr] : undefined)
    const where = (a: Agent) => stand(a, r.marks[a.id], prFor(r.marks[a.id]))
    const ids = new Set(r.agents.map(a => a.id))
    const roots = r.agents.filter(a => !a.parent || !ids.has(a.parent))
    const lanes = roots.filter(a => isLane(r, a))
    const merged = lanes.filter(a => where(a).tone === 'done')
    const open = lanes.filter(a => !merged.includes(a))
    const others = roots.filter(a => !isLane(r, a) && isLive(a))
    const stuck = open.filter(a => r.marks[a.id]?.blocked)
    // Raised, and still silent as long again: no one it was raised with got it moving.
    const ignored = r.agents.filter(a => isLive(a) && r.now - (r.marks[a.id]?.nudged ?? r.now) >= FROZEN)
    const hush = (a: Agent, pad = ''): RenderChildren => {
      const m = r.marks[a.id]
      const quiet = quietOf(a, m, r.now, sample ? 0 : awake)
      if (!isLive(a) || quiet < 5 * 60_000 || r.agents.some(x => x.parent === a.id && isLive(x))) return null
      if (a.status === 'idle') return null
      if (isWaiting(a, m) && !m?.nudged) return <Text dimColor>{pad}Waiting on background work for {ago(quiet)}</Text>
      return <Text color="warning">{pad}No new action for {ago(quiet)}{m?.nudged ? ', asked to check' : ''}</Text>
    }
    const working = r.agents.filter(isLive).length
    const view = (a: Agent) => () => (sample ? undefined : void $.ui.view({ agentId: a.id }))

    const clip = (text: string, n: number) => (text.length > n ? `${text.slice(0, Math.max(1, n - 1))}…` : text)
    const inner = wide - 4
    const kids = (parent: Agent, depth: number): RenderChildren[] => {
      const all = r.agents.filter(a => a.parent === parent.id)
      const done = all.filter(a => !isLive(a)).length
      const pad = '  '.repeat(depth)
      return [
        ...all.filter(isLive).flatMap(a => [
          <Box justifyContent="space-between">
            <Box>
              <Text color="suggestion">{pad}● </Text>
              <Button key={`open-${a.id}`} plain onPress={view(a)}>{clip(a.title, inner - pad.length - 9)}</Button>
            </Box>
            <Text dimColor>{ago(r.now - a.start)}</Text>
          </Box>,
          r.marks[a.id]?.doing ? <Text dimColor wrap="truncate">{pad}  {r.marks[a.id]!.doing}</Text> : null,
          hush(a, `${pad}  `),
          ...kids(a, depth + 1),
        ]),
        done > 0 ? <Text color="success">{pad}✓ <Text dimColor>{done} finished</Text></Text> : null,
      ]
    }
    const bar = (step: number, tint: Color, room: number) => {
      const cell = Math.max(2, Math.floor((room - STEPS.length + 1) / STEPS.length))
      return (
        <Box columnGap={1}>
          {STEPS.map((_, i) => i < step ? <Text color="success">{'━'.repeat(cell)}</Text> : i === step ? <Text color={tint}>{'█'.repeat(cell)}</Text> : <Text dimColor>{'─'.repeat(cell)}</Text>)}
        </Box>
      )
    }
    const lane = (a: Agent) => {
      const m = r.marks[a.id]!
      const s = where(a)
      const tint = color(s)
      const all = family(r.agents, a)
      const under = all.slice(1)
      const usd = all.reduce((n, x) => n + x.usd, 0)
      const facts = [
        `${tokens(all.reduce((n, x) => n + x.tokens, 0))} tokens`,
        m.files.length > 0 ? `${m.files.length} file${m.files.length > 1 ? 's' : ''}` : '',
      ].filter(Boolean).join(' · ')
      const badge = ` #${m.issue}${m.side ? ` ${m.side}` : ''} `
      return (
        <Box flexDirection="column" borderStyle="round" borderColor={tint} paddingX={1}>
          <Box justifyContent="space-between">
            <Box columnGap={1}>
              <Text bold inverse color={tint}>{badge}</Text>
              <Button key={`open-${a.id}`} plain onPress={view(a)}><Text bold>{clip(nameOf(a.title), inner - badge.length - 9)}</Text></Button>
            </Box>
            <Text dimColor>{ago((a.end ?? r.now) - a.start)}</Text>
          </Box>
          <Box marginTop={1}>{bar(s.step, tint, inner)}</Box>
          <Box justifyContent="space-between">
            <Text bold color={tint}>{s.word}</Text>
            {m.pr ? <Text dimColor>PR #{m.pr}</Text> : null}
          </Box>
          {m.blocked ? <Text wrap="wrap">{m.blocked}</Text> : null}
          {isLive(a) && m.doing ? (
            <Box flexDirection="column" marginTop={1}>
              <Text wrap="truncate"><Text color={tint}>▸ </Text>{m.doing}</Text>
              {m.recent.map(one => <Text dimColor wrap="truncate">  {one}</Text>)}
            </Box>
          ) : null}
          {hush(a)}
          {under.length > 0 && (
            <Box flexDirection="column" marginTop={1}>
              <Text dimColor>Subagents</Text>
              {kids(a, 0)}
            </Box>
          )}
          <Box marginTop={1}><Text wrap="truncate">{usd >= 0.01 ? <Text color="success">${usd.toFixed(2)}</Text> : null}<Text dimColor>{usd >= 0.01 ? ' · ' : ''}{facts}</Text></Text></Box>
        </Box>
      )
    }

    const usd = r.agents.reduce((n, a) => n + a.usd, 0)
    const since = roots.length > 0 ? ago(r.now - Math.min(...roots.map(a => a.start))) : ''
    const counts = STEPS.map((word, i) => ({ word, n: open.filter(a => !stuck.includes(a) && where(a).step === i).length, i })).filter(c => c.n > 0)
    return (
      <Box flexDirection="column">
        <Box justifyContent="space-between">
          <Text bold>{sample ? 'Sample run · ' : ''}{r.focus ? `Focus: ${r.focus}` : 'This terminal'}</Text>
          <Text dimColor>{since}</Text>
        </Box>
        {lanes.length > 0 && (
          <Text>
            <Text color="success" bold>{merged.length} of {lanes.length} merged</Text>
            {counts.map(c => <Text>  <Text color={STAGE[c.i]!}>●</Text> {c.n} {c.word[0]!.toLowerCase() + c.word.slice(1)}</Text>)}
          </Text>
        )}
        <Text><Text dimColor>{working} agent{working === 1 ? '' : 's'} working</Text>{usd >= 0.01 ? <Text><Text dimColor> · </Text><Text color="success">${usd.toFixed(2)}</Text><Text dimColor> on agents</Text></Text> : null}</Text>
        {(stuck.length > 0 || r.parked.length > 0 || ignored.length > 0) && (
          <Box flexDirection="column" borderStyle="round" borderColor="warning" paddingX={1}>
            <Text bold color="warning">Needs you</Text>
            {stuck.map(a => <Text><Text bold>#{r.marks[a.id]!.issue} {nameOf(a.title)}</Text>: {r.marks[a.id]!.blocked}</Text>)}
            {ignored.map(a => <Text><Text bold>{nameOf(a.title)}</Text>: still silent {ago(r.now - r.marks[a.id]!.nudged!)} after it was raised</Text>)}
            {r.parked.map(p => <Text><Text bold>#{p.issue}</Text>: {p.why}</Text>)}
          </Box>
        )}
        {open.filter(a => !stuck.includes(a)).map(lane)}
        {others.length > 0 && (
          <Box flexDirection="column" borderStyle="round" borderDimColor paddingX={1}>
            <Text bold>Other agents</Text>
            {others.flatMap(a => [
              <Box justifyContent="space-between">
                <Box><Text color="suggestion">● </Text><Button key={`open-${a.id}`} plain onPress={view(a)}>{clip(a.title, inner - 9)}</Button></Box>
                <Text dimColor>{ago(r.now - a.start)}</Text>
              </Box>,
              r.marks[a.id]?.doing ? <Text dimColor wrap="truncate">  {r.marks[a.id]!.doing}</Text> : null,
              hush(a, '  '),
              ...kids(a, 1),
            ])}
          </Box>
        )}
        {merged.map(a => <Text wrap="truncate"><Text color="success">✓ </Text>#{r.marks[a.id]!.issue} {nameOf(a.title)} <Text dimColor>merged, PR #{r.marks[a.id]!.pr}</Text></Text>)}
        {r.agents.length === 0 && <Text dimColor>No agents yet. Lanes appear here when /orchestrate or /drive starts them.</Text>}
      </Box>
    )
  })
}
