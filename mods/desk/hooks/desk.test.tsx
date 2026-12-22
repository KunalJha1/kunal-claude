import { expect, test } from 'claude-code/testing'

import { ago, ciOf, countChanged, parsePrs, parseWorktrees, rootOf, take } from './model'

test('PR checks read as passed, running, failed or none', () => {
  expect(ciOf([])).toBe('none')
  expect(ciOf([{ conclusion: 'SUCCESS' }, { conclusion: 'SKIPPED' }])).toBe('passed')
  expect(ciOf([{ conclusion: 'SUCCESS' }, { status: 'IN_PROGRESS', conclusion: '' }])).toBe('running')
  expect(ciOf([{ status: 'COMPLETED', conclusion: 'FAILURE' }, { status: 'QUEUED' }])).toBe('failed')
  expect(ciOf([{ state: 'PENDING' }])).toBe('running')
  const [pr] = parsePrs('[{"number":7,"title":"Fix it","headRefName":"fix","isDraft":true,"statusCheckRollup":[]}]')
  expect(pr).toEqual({ number: 7, title: 'Fix it', branch: 'fix', isDraft: true, ci: 'none' })
})

test('worktrees, changed files and the shared root are read from git', () => {
  const out = 'worktree /r\nHEAD abc\nbranch refs/heads/main\n\nworktree /r-wt\nHEAD def\ndetached\n\n'
  expect(parseWorktrees(out)).toEqual([
    { path: '/r', branch: 'main' },
    { path: '/r-wt', branch: '(detached)' },
  ])
  expect(countChanged(' M a.ts\n?? b.ts\n')).toBe(2)
  expect(rootOf('/Users/k/repo/.git\n')).toBe('/Users/k/repo')
})

test('the dump hands back the item asked for and keeps the rest', () => {
  const items = [{ text: 'a', at: 0 }, { text: 'b', at: 0 }, { text: 'c', at: 0 }]
  expect(take(items, 2)).toEqual({ item: { text: 'b', at: 0 }, rest: [{ text: 'a', at: 0 }, { text: 'c', at: 0 }] })
  expect(take(items, 9).item).toBe(undefined)
  expect(take(items, 0).item).toBe(undefined)
  expect(ago(90_000)).toBe('1m')
  expect(ago(3 * 86_400_000)).toBe('3d')
})

test('/dump parks an idea in this repo and /dump take starts it', async ($, on) => {
  const store = new Map<string, unknown>()
  const submitted: string[] = []
  on('session.cwd', () => ({ value: '/r' }))
  on('process.run', () => ({ value: { exitCode: 0, stdout: '/r/.git\n', stderr: '' } }))
  on('clock.now', () => ({ value: 1000 }))
  on('store.get', (_, e) => ({ value: store.get((e as { key: string }).key) }))
  on('store.set', (_, e) => {
    const { key, value } = e as { key: string; value: unknown }
    store.set(key, value)

    return { value: { isSet: true, version: 1 } }
  })
  on('prompt.submit', (_, e) => {
    submitted.push((e as { text: string }).text)

    return { value: {} }
  })

  const added = await $.command.run({ command: 'dump', args: 'try the paginated fund directory' })
  expect(added.text).toBe("Dumped (1 in this repo's dump). /dump take 1 to start it.")
  expect(store.get('dump:/r')).toEqual([{ text: 'try the paginated fund directory', at: 1000 }])

  const started = await $.command.run({ command: 'dump', args: 'take 1' })
  expect(started.text).toBe('Starting: try the paginated fund directory')
  expect(store.get('dump:/r')).toEqual([])
})
