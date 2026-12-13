import { expect, mock, test } from 'claude-code/testing'

import { laneOf, landingOf, mergeAgents, nameOf, prOf, reportOf, stallsOf, stepOf } from '../hooks/model'

const PANE = { plugin: 'lanes', component: 'Pane', requestId: 'lanes', surface: 'terminal', props: { title: 'Lanes', isFocused: false, bodyColumns: 48, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} } } as const

test('reads the brief, commands, reports and GitHub', async () => {
  expect(laneOf('Payroll filings', 'Build the be side of issue #139 and open its PR.')).toEqual({ issue: 139, side: 'be' })
  expect(laneOf('Find the tax tests', 'Look at issue #12')).toEqual({})
  expect(stepOf('task test -- --affected')).toBe(2)
  expect(stepOf('gh pr create --title x')).toBe(3)
  expect(landingOf('task ci:gh -- 812')).toEqual({ pr: 812, does: 'ci' })
  expect(landingOf('task ci:gh -- 812 --cancel')).toBe(undefined)
  expect(landingOf('task ci:local -- --main --since abc')).toBe(undefined)
  expect(landingOf('task merge -- 812')).toEqual({ pr: 812, does: 'merge' })
  expect(reportOf('#139 blocked: needs a key').blocked).toBe('needs a key')
  expect(prOf('{"state":"OPEN","statusCheckRollup":[{"context":"CI passed","state":"FAILURE"}]}')).toEqual({ state: 'open', ci: 'failed' })
})

test('a lane is known by its label or a reworded brief', async () => {
  const brief = (what: string) => `You are one lane of \`/drive\` in the example repo (/x). ${what} and open its PR.`
  expect(laneOf('Lane: #1213 add a bank account', brief('Fix issue #1213 (a blocker)')).issue).toBe(1213)
  expect(laneOf('Lane: #1175 be account numbering', brief('Build the backend half of issue #1175'))).toEqual({ issue: 1175, side: 'be' })
  expect(laneOf('Tab fix', brief('Fix issue #1217'))).toEqual({ issue: 1217 })
  expect(laneOf('Land all open PRs', 'Land every open PR by following `.claude/skills/land/SKILL.md`')).toEqual({})
  expect(nameOf('Lane: #1175 be account numbering')).toBe('account numbering')
})

test('a long-running lane outlives newer finished agents', async () => {
  const a = (id: string, status: string) => ({ id, title: id, type: 'x', status, start: 0, tokens: 0, usd: 0 })
  const kept = mergeAgents([], [a('lane', 'running'), ...Array.from({ length: 120 }, (_, i) => a(`r${i}`, 'completed'))], 1)
  expect(kept.some(x => x.id === 'lane')).toBe(true)
  expect(kept.length).toBe(81)
})

test('a lane already running when the mod loads gets its steps', async ($, on) => {
  const clock = mock.clock(on, { now: 1_800_000_000_000 })
  on('command.register', () => ({ value: { command: 'lanes' } }))
  on('ui.status', () => ({ value: undefined }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('tool.call', () => ({ result: {} as never }))
  on('agent.list', () => ({ value: [{ id: 'z1', description: 'Lane: #1213 add a bank account', type: 'general-purpose', status: 'running', startTime: clock.now(), tokenCount: 0 }] as never }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.tool.call({ tool: 'Bash', command: 'task test', description: 'Run tests', agentId: 'z1' } as never)
  await clock.advance(3000)
  const ui = await $.ui.mount(PANE)
  expect((await ui.find({ type: 'Text', text: /#1213/ })) !== undefined).toBe(true)
  expect((await ui.find({ type: 'Text', text: /Testing/ })) !== undefined).toBe(true)
  expect((await ui.find({ type: 'Text', text: /Other agents/ })) === undefined).toBe(true)
  await ui.unmount()
})

const MIN = 60_000
const row = (id: string, status: string, parent?: string) => ({ id, parent, title: id, type: 'x', status, start: 0, tokens: 0, usd: 0 })
const mark = (at: number, more = {}) => ({ step: 0, doing: 'x', recent: [], calls: 1, files: [], at, ...more })

test('only a silent agent mid-turn is frozen; waiting on background work is not', async () => {
  const at = (now: number, agents: ReturnType<typeof row>[], marks = {}, awake = 0) =>
    stallsOf({ agents, marks, prs: {}, parked: [], now }, awake).map(s => [s.agent.id, s.kind, s.tell?.id])
  const nested = [row('lane', 'waiting'), row('review', 'running', 'lane')]
  expect(at(19 * MIN, nested)).toEqual([])
  expect(at(21 * MIN, nested)).toEqual([['review', 'frozen', 'lane']])
  expect(at(21 * MIN, [row('lane', 'running')])).toEqual([['lane', 'frozen', undefined]])
  expect(at(71 * MIN, [row('lane', 'waiting')])).toEqual([])
  expect(at(71 * MIN, [row('lane', 'running')], { lane: mark(1, { isResting: true }) })).toEqual([])
  expect(at(91 * MIN, [row('lane', 'waiting')])).toEqual([['lane', 'overdue', 'lane']])
  expect(at(600 * MIN, [row('mate', 'idle')])).toEqual([])
  expect(at(600 * MIN, nested, {}, 590 * MIN)).toEqual([])
  expect(at(600 * MIN, [row('lane', 'completed')])).toEqual([])
})

for (const isOn of [true, false]) {
  test(`a frozen review is raised with its lane once, then with the person (steering ${isOn ? 'on' : 'off'})`, async ($, on) => {
    const clock = mock.clock(on, { now: 1_800_000_000_000 })
    const sent: { to: unknown; text: string }[] = []
    const prompts: string[] = []
    on('command.register', () => ({ value: { command: 'lanes' } }))
    on('ui.status', () => ({ value: undefined }))
    on('ui.toast', () => ({ value: undefined }))
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('tool.call', () => ({ result: {} as never }))
    on('session.send', (_, e) => { sent.push({ to: e.to, text: e.text }); return { isDelivered: true } })
    on('prompt.submit', (_, e) => { prompts.push(e.text); return { text: e.text } as never })
    const start = clock.now()
    let review = 'running'
    on('agent.list', () => ({ value: [
      { id: 'l1', description: 'Lane: #1174 be', type: 'x', status: 'waiting', startTime: start, tokenCount: 0 },
      { id: 'c1', description: 'code-review', type: 'x', status: review, parentId: 'l1', startTime: start, tokenCount: 0 },
    ] as never }))
    await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
    await $.command.run({ command: 'lanes', args: `steer ${isOn ? 'on' : 'off'}` } as never)
    await $.tool.call({ tool: 'Bash', command: 'git diff', description: 'Read the diff', agentId: 'c1' } as never)
    for (let i = 0; i < 18 * 20; i++) await clock.advance(3000)
    expect(sent.length).toBe(0)
    for (let i = 0; i < 12 * 20; i++) await clock.advance(3000)
    expect(sent.length).toBe(isOn ? 1 : 0)
    if (isOn) expect(/code-review.*frozen.*Read the diff/s.test(sent[0]!.text)).toBe(true)
    for (let i = 0; i < 15 * 20; i++) await clock.advance(3000)
    expect(sent.length).toBe(isOn ? 1 : 0)
    expect(prompts.length).toBe(0)
    const ui = await $.ui.mount(PANE)
    expect((await ui.find({ type: 'Text', text: /No new action for/ })) !== undefined).toBe(true)
    expect((await ui.find({ type: 'Text', text: /still silent/ })) !== undefined).toBe(isOn)
    await ui.unmount()
  })
}

test('a frozen lane is raised with the main session', async ($, on) => {
  const clock = mock.clock(on, { now: 1_800_000_000_000 })
  const prompts: string[] = []
  on('command.register', () => ({ value: { command: 'lanes' } }))
  on('ui.status', () => ({ value: undefined }))
  on('ui.toast', () => ({ value: undefined }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('prompt.submit', (_, e) => { prompts.push(e.text); return { text: e.text } as never })
  const start = clock.now()
  on('agent.list', () => ({ value: [{ id: 'l1', description: 'Lane: #7 x', type: 'x', status: 'running', startTime: start, tokenCount: 0 }] as never }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  for (let i = 0; i < 45 * 20; i++) await clock.advance(3000)
  expect(prompts.length).toBe(1)
  expect(/Lane: #7 x.*stop it and resume/s.test(prompts[0]!)).toBe(true)
})

test('a lane, its nested subagents and its PR are followed to the merge', async ($, on) => {
  const clock = mock.clock(on, { now: 1_800_000_000_000 })
  let github = '{"state":"OPEN","statusCheckRollup":[]}'
  let agents: Record<string, unknown>[] = []
  const agent = (id: string, description: string, parentId?: string, status = 'running') => ({ id, description, type: 'general-purpose', status, parentId, kind: 'local_agent', taskStatus: 'running', label: '', startTime: clock.now(), cwd: '/', tokenCount: 0, tokenSamples: [], hasRow: true })
  let spawned = 'a1'
  on('command.register', () => ({ value: { command: 'lanes' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.status', () => ({ value: undefined }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('agent.list', () => ({ value: agents as never }))
  on('agent.spawn', () => ({ model: 'm', agentId: spawned }))
  on('process.run', () => ({ value: { exitCode: 0, stdout: github, stderr: '' } as never }))
  on('tool.call', (_, e) => ({ result: (e.tool === 'Bash' && e.command.includes('pr create') ? { stdout: 'https://github.com/x/y/pull/812' } : {}) as never }))
  on('turn.complete', (_, e) => ({ text: e.answer }))

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  agents = [agent('a1', 'Payroll filings')]
  await $.agent.spawn({ prompt: 'Build the be side of issue #139 and open its PR.', description: 'Payroll filings' } as never)
  spawned = 'a2'
  agents.push(agent('a2', 'Map the engine', 'a1'))
  await $.agent.spawn({ prompt: 'look', description: 'Map the engine', parentAgentId: 'a1' } as never)
  await $.tool.call({ tool: 'Bash', command: 'task test -- --affected', description: 'Run affected tests', agentId: 'a1' } as never)
  await clock.advance(3000)

  const ui = await $.ui.mount(PANE)
  const has = async (text: RegExp) => expect((await ui.find({ type: 'Text', text })) !== undefined).toBe(true)
  await has(/Testing/)
  await has(/Run affected tests/)
  expect((await ui.find({ type: 'Button', text: /Map the engine/ })) !== undefined).toBe(true)

  await $.tool.call({ tool: 'Bash', command: 'gh pr create', agentId: 'a1' } as never)
  await $.tool.call({ tool: 'Skill', skill: 'code-review', agentId: 'a1' } as never)
  await has(/In review/)
  await has(/PR #812/)

  agents = [agent('a1', 'Payroll filings', undefined, 'completed')]
  await $.tool.call({ tool: 'Bash', command: 'task ci:gh -- 812' })
  await clock.advance(3000)
  await has(/In CI/)

  github = '{"state":"MERGED","statusCheckRollup":[{"context":"CI passed","state":"SUCCESS"}]}'
  await clock.advance(63_000)
  await has(/1 of 1 merged/)
  await ui.unmount()
})

test('the sample run draws on every surface', async ($, on) => {
  on('command.register', () => ({ value: { command: 'lanes' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  await $.command.run({ command: 'lanes', args: 'demo' } as never)
  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    expect((await ui.find({ type: 'Text', text: /needs an email vendor account/ })) !== undefined).toBe(true)
    await ui.unmount()
  }
})
