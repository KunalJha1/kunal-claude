import { expect, test } from 'claude-code/testing'

import { activity, elapsed, isUnder, parseCwds, parseListeners } from './activity'
import { cells, formatTokens, hasBackgroundWork, splitHint, tipColor } from './meter'

const HINT = '⏵⏵ auto mode on (shift+tab to cycle) · esc to interrupt'

test('the mode line carries context, bar and cost', async ($, on) => {
  on('session.usage', () => ({
    value: {
      startedAt: 0,
      context: { tokens: 250_000, window: 1_000_000, percent: 25 },
      rateLimits: [],
      cost: { usd: 1.234 },
    },
  }))
  const ui = await $.ui.mount({
    plugin: 'atc-footer',
    component: 'PromptHint',
    surface: 'terminal',
    props: { isDraft: false, isWorking: true, hint: HINT },
  })
  const line = (await ui.find({ type: 'Text' }))?.text ?? ''

  expect(line).toBe(
    '⠋ working · ⏵⏵ auto mode on · 250k/1.0M ━━━╸━━━━━━━━━━ $1.23 · esc to interrupt',
  )
  await ui.unmount()
})

test('a fresh session reads zero', () => {
  expect(formatTokens(0)).toBe('0')
  expect(formatTokens(999_900)).toBe('1.0M')
  const isFilled = (cell: { color: string }) => cell.color !== '#4a4a4a'
  expect(cells(0).some(isFilled)).toBe(false)
  expect(cells(0.001).filter(isFilled).length).toBe(1)
  expect(cells(2).every(isFilled)).toBe(true)
})

test('a hint without a mode is kept', () => {
  expect(splitHint('? for shortcuts')).toEqual({
    mode: '',
    color: 'warning',
    rest: '? for shortcuts',
  })
})

test('the text matches the tip of the bar', () => {
  expect(tipColor(0)).toBe('#5ed6a0')
  expect(tipColor(0.5)).toBe(cells(0.5)[6]?.color)
  expect(tipColor(1)).toBe('#f2707a')
})

test('background work stays on the line, in parts that wrap whole', async ($, on) => {
  on('session.usage', () => ({
    value: {
      startedAt: 0,
      context: { tokens: 0, window: 1_000_000, percent: 0 },
      rateLimits: [],
      cost: { usd: 0 },
    },
  }))
  const ui = await $.ui.mount({
    plugin: 'atc-footer',
    component: 'PromptHint',
    surface: 'terminal',
    props: {
      isDraft: false,
      isWorking: true,
      hint: '⏵⏵ auto mode on · 2 shells · esc to interrupt',
    },
  })
  const line = (await ui.find({ type: 'Text' }))?.text ?? ''

  expect(line).toBe(
    '⠋ working · ⏵⏵ auto mode on · 0/1.0M ━━━━━━━━━━━━━━ $0.00 · 2\u00a0shells · esc\u00a0to\u00a0interrupt',
  )
  await ui.unmount()
})

test('only background work counts as background work', () => {
  expect(hasBackgroundWork('1 shell')).toBe(true)
  expect(hasBackgroundWork('3 background agents · esc to interrupt')).toBe(true)
  expect(hasBackgroundWork('? for shortcuts')).toBe(false)
  expect(hasBackgroundWork('esc to interrupt')).toBe(false)
})

test('the footer says whether Claude works, waits, finished or hands back', () => {
  expect(activity({ status: 'busy', since: 0, now: 75_000, tick: 2 })).toEqual({ glyph: '⠹', label: '1m 15s', color: 'claude' })
  expect(activity({ status: 'waiting', now: 0, tick: 0 }).label).toBe('needs you')
  expect(activity({ status: 'idle', now: 0, tick: 0, doneAt: 1 }).label).toBe('done')
  expect(activity({ status: 'idle', now: 0, tick: 0 }).label).toBe('your turn')
  expect(elapsed(9_400)).toBe('9s')
  expect(elapsed(3_600_000 * 1 + 12 * 60_000)).toBe('1h 12m')
})

test('an idle prompt after a finished task shows the tick', async ($, on) => {
  on('session.usage', () => ({
    value: { startedAt: 0, context: { tokens: 0, window: 1_000_000, percent: 0 }, rateLimits: [], cost: { usd: 0 } },
  }))
  on('clock.now', () => ({ value: 5 }))
  on('session.root', () => ({ value: '/Users/k/InstaTax' }))
  on('ui.notify', () => ({ value: { isSent: true, channel: 'terminal_bell' } }))
  const marked = await $.tool.call({ tool: 'mcp__atc-footer__done', summary: 'PR merged' })
  expect(marked.result).toBe('Marked done.')
  const ui = await $.ui.mount({
    plugin: 'atc-footer',
    component: 'PromptHint',
    surface: 'terminal',
    props: { isDraft: false, isWorking: false, hint: '? for shortcuts' },
  })
  const line = (await ui.find({ type: 'Text' }))?.text ?? ''

  expect(line.startsWith('✓ done · 0/1.0M')).toBe(true)
  await ui.unmount()
})

test('servers are read from lsof and kept to the project folder', () => {
  const listening = parseListeners('p101\ncnode\nn*:5173\nn[::1]:5173\np202\ncPython\nn127.0.0.1:8461\n')
  expect(listening).toEqual([
    { pid: 101, port: 5173, command: 'node' },
    { pid: 202, port: 8461, command: 'Python' },
  ])
  const cwds = parseCwds('p101\nfcwd\nn/Users/k/InstaTax/site\np202\nfcwd\nn/Users/k/InstaTax-1\n')
  expect(isUnder(cwds.get(101) ?? '', '/Users/k/InstaTax')).toBe(true)
  expect(isUnder(cwds.get(202) ?? '', '/Users/k/InstaTax')).toBe(false)
})
