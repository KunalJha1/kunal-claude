import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Desk, Dirty, Item, Pr, Unpushed } from '../types'
import { ago, countChanged, parsePrs, parseWorktrees, rootOf, sortDirty, take, tilde } from './model'

const PANE = 'desk'
const desk = atom({ plugin: 'desk', key: 'desk' } as const, null as Desk | null, { shape: 'desk-1' })
const dump = atom({ plugin: 'desk', key: 'dump' } as const, [] as Item[], { shape: 'dump-1' })

const REFRESH_MS = 60_000
const CI_GLYPH: Record<Pr['ci'], string> = { passed: '✓', failed: '✗', running: '●', none: '·' }
const CI_COLOR = { passed: 'success', failed: 'error', running: 'warning', none: 'inactive' } as const

let refreshing = false
let timer: { cancel: () => void } | undefined

const git = ($: EngineInterface, cwd: string, ...args: string[]) =>
  $.process.run(['git', ...args], { cwd }).catch(() => undefined)

/** The repository's main folder, shared by its worktrees; the session's folder outside git. */
const rootFor = async ($: EngineInterface): Promise<string> => {
  const here = await $.session.cwd()
  const common = await git($, here, 'rev-parse', '--path-format=absolute', '--git-common-dir')

  return common?.exitCode === 0 ? rootOf(common.stdout) : here
}

const keyOf = (root: string) => `dump:${root}`

const loadDump = async ($: EngineInterface, root: string): Promise<Item[]> => {
  const stored = await $.store.get(keyOf(root))

  return Array.isArray(stored) ? (stored as Item[]) : []
}

const saveDump = async ($: EngineInterface, root: string, items: Item[]) => {
  await $.store.set(keyOf(root), items)
  await update($, dump, () => items)
}

const refresh = async ($: EngineInterface) => {
  if (refreshing) return
  refreshing = true
  try {
    const root = await rootFor($)
    const notes: string[] = []
    await saveDump($, root, await loadDump($, root))

    const listed = await git($, root, 'worktree', 'list', '--porcelain')
    const trees = listed?.exitCode === 0 ? parseWorktrees(listed.stdout) : []
    if (!listed || listed.exitCode !== 0) notes.push('Not a git repository.')

    const dirty: Dirty[] = []
    for (const t of trees.slice(0, 20)) {
      const status = await git($, t.path, 'status', '--porcelain')
      const files = status?.exitCode === 0 ? countChanged(status.stdout) : 0
      if (files > 0) dirty.push({ ...t, files })
    }

    const unpushed: Unpushed[] = []
    const heads = await git($, root, 'for-each-ref', '--format=%(refname:short)', 'refs/heads')
    for (const branch of (heads?.stdout ?? '').split('\n').filter(Boolean).slice(0, 60)) {
      const count = await git($, root, 'rev-list', '--count', branch, '--not', '--remotes')
      const commits = Number(count?.stdout.trim() ?? 0)
      if (commits > 0) unpushed.push({ branch, commits })
    }

    let prs: Pr[] = []
    if (trees.length > 0) {
      const gh = await $.process
        .run(
          ['gh', 'pr', 'list', '--author', '@me', '--state', 'open', '--limit', '50', '--json', 'number,title,headRefName,isDraft,statusCheckRollup'],
          { cwd: root },
        )
        .catch(() => undefined)
      if (gh?.exitCode === 0) prs = parsePrs(gh.stdout)
      else notes.push('Open PRs need gh, signed in, with a GitHub remote.')
    }

    const at = await $.clock.now()
    await update($, desk, () => ({
      root,
      at,
      prs,
      unpushed: unpushed.sort((a, b) => b.commits - a.commits),
      dirty: sortDirty(dirty, root),
      notes,
    }))
  } finally {
    refreshing = false
  }
}

const openDesk = async ($: EngineInterface) => {
  const root = await rootFor($)
  void refresh($)
  timer?.cancel()
  timer = $.clock.every(REFRESH_MS, () => void refresh($))
  await $.ui.open({ id: PANE, title: `Desk · ${root.split('/').pop()}`, columns: 72 })
}

const addToDump = async ($: EngineInterface, text: string) => {
  const root = await rootFor($)
  const items = [...(await loadDump($, root)), { text, at: await $.clock.now() }]
  await saveDump($, root, items)

  return items.length
}

const takeFromDump = async ($: EngineInterface, n: number) => {
  const root = await rootFor($)
  const { item, rest } = take(await loadDump($, root), n)
  if (item) await saveDump($, root, rest)

  return item
}

const listing = (items: readonly Item[], now: number) =>
  items.length === 0
    ? 'The dump is empty.'
    : items.map((it, i) => `${i + 1}. ${it.text}  (${ago(now - it.at)} ago)`).join('\n')

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'desk',
      description: "Show this repo's open work: your PRs, unpushed branches, uncommitted worktrees and the dump",
    })
    await $.command.register({
      name: 'dump',
      description: 'Park an idea for later, or pull one back: /dump <idea>, /dump take <n>, /dump drop <n>, /dump to list',
      argumentHint: '<idea> | take <n> | drop <n>',
    })
    await $.tool.register({
      name: 'dump',
      description:
        "Park a piece of work in this repo's dump to pick up later. Use it when the person says to dump, park, save for later or backlog something, or when you find follow-up work they didn't ask for now.",
      isDeferred: false,
      inputSchema: {
        type: 'object',
        properties: { text: { type: 'string', description: 'The work, one line, enough to start from cold' } },
        required: ['text'],
      },
    })
    await $.tool.register({
      name: 'dump_list',
      description: "List this repo's dump: work parked for later, numbered from 1.",
      isDeferred: false,
      isReadOnly: true,
    })
    await $.tool.register({
      name: 'dump_take',
      description: "Take item n (from 1) out of this repo's dump to work on it now. Returns the item's text.",
      isDeferred: false,
      inputSchema: { type: 'object', properties: { n: { type: 'number' } }, required: ['n'] },
    })

    return next(e)
  })

  on('command.run', { command: 'desk' }, async $ => {
    await openDesk($)

    return { text: 'Desk opened.' }
  })

  on('command.run', { command: 'dump' }, async ($, e) => {
    const args = e.args.trim()
    const [verb, n] = args.split(/\s+/)
    if (args === '') {
      const root = await rootFor($)
      await openDesk($)

      return { text: listing(await loadDump($, root), await $.clock.now()) }
    }
    if ((verb === 'take' || verb === 'drop') && n !== undefined && /^\d+$/.test(n)) {
      const item = await takeFromDump($, Number(n))
      if (!item) return { text: `There is no item ${n} in the dump.` }
      if (verb === 'take') void $.prompt.submit({ text: `From my dump: ${item.text}` }).catch(() => undefined)

      return { text: verb === 'take' ? `Starting: ${item.text}` : `Dropped: ${item.text}` }
    }
    const count = await addToDump($, args)

    return { text: `Dumped (${count} in this repo's dump). /dump take ${count} to start it.` }
  })

  on('tool.run', { tool: 'mcp__desk__dump' }, async ($, e) => {
    const text = String((e as { text?: unknown }).text ?? '').trim()
    if (!text) return { deny: 'Give the work as text.' }
    const count = await addToDump($, text)

    return { result: `Parked as item ${count}.` }
  })

  on('tool.run', { tool: 'mcp__desk__dump_list' }, async $ => {
    const root = await rootFor($)

    return { result: listing(await loadDump($, root), await $.clock.now()) }
  })

  on('tool.run', { tool: 'mcp__desk__dump_take' }, async ($, e) => {
    const item = await takeFromDump($, Number((e as { n?: unknown }).n))
    if (!item) return { deny: 'No such item in the dump.' }

    return { result: item.text }
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text } = $.ui.resolve(e)
    const d = await read($, desk)
    const items = await read($, dump)
    if (!d) return <Text dimColor>Reading this repo…</Text>
    const now = await $.clock.now()
    const home = d.root.match(/^(\/Users\/[^/]+|\/home\/[^/]+)/)?.[1] ?? ''
    const width = Math.max(30, (e.props.bodyColumns ?? 72) - 2)
    const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s)

    const head = (title: string, n: number) => (
      <Text bold>
        {title} <Text dimColor>({n})</Text>
      </Text>
    )

    return (
      <Box flexDirection="column" gap={1}>
        <Text dimColor>
          {tilde(d.root, home)} · read {ago(now - d.at)} ago
        </Text>

        <Box flexDirection="column">
          {head('Open PRs', d.prs.length)}
          {d.prs.length === 0 ? <Text dimColor>  none</Text> : null}
          {d.prs.map(pr => (
            <Text wrap="truncate-end">
              {'  '}
              <Text color={CI_COLOR[pr.ci]}>{CI_GLYPH[pr.ci]}</Text> #{pr.number}{' '}
              {cut(pr.title, width - 22)}
              <Text dimColor>
                {' '}
                {pr.isDraft ? 'draft · ' : ''}
                {pr.ci}
              </Text>
            </Text>
          ))}
        </Box>

        <Box flexDirection="column">
          {head('Unpushed', d.unpushed.length)}
          {d.unpushed.length === 0 ? <Text dimColor>  none</Text> : null}
          {d.unpushed.map(u => (
            <Text wrap="truncate-end">
              {'  '}
              <Text color="warning">↑</Text> {cut(u.branch, width - 16)}{' '}
              <Text dimColor>
                {u.commits} commit{u.commits === 1 ? '' : 's'}
              </Text>
            </Text>
          ))}
        </Box>

        <Box flexDirection="column">
          {head('Uncommitted', d.dirty.length)}
          {d.dirty.length === 0 ? <Text dimColor>  none</Text> : null}
          {d.dirty.map(w => (
            <Text wrap="truncate-end">
              {'  '}
              <Text color="suggestion">✎</Text> {w.branch}{' '}
              <Text dimColor>
                {w.files} file{w.files === 1 ? '' : 's'} · {tilde(w.path, home)}
              </Text>
            </Text>
          ))}
        </Box>

        <Box flexDirection="column">
          {head('Dump', items.length)}
          {items.length === 0 ? <Text dimColor>{'  empty: /dump <idea> parks one'}</Text> : null}
          {items.map((it, i) => (
            <Text wrap="truncate-end">
              {'  '}
              <Text color="claude">{i + 1}.</Text> {cut(it.text, width - 14)} <Text dimColor>{ago(now - it.at)}</Text>
            </Text>
          ))}
        </Box>

        {d.notes.map(note => (
          <Text color="warning">{note}</Text>
        ))}
        <Text dimColor>{'/dump <idea> parks one · /dump take 2 starts one · /dump drop 2 removes it'}</Text>
      </Box>
    )
  })
}
