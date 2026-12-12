import { expect, test } from 'claude-code/testing'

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
    '⏵⏵ auto mode on · 250k/1.0M ━━━╸━━━━━━━━━━ $1.23 · esc to interrupt',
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

test('background work moves to a second line', async ($, on) => {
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
  const lines = (await ui.findAll({ type: 'Text' })).map(line => line.text)

  expect(lines[0]).toBe('⏵⏵ auto mode on · 0/1.0M ━━━━━━━━━━━━━━ $0.00')
  expect(lines).toContain('2 shells · esc to interrupt')
  await ui.unmount()
})

test('only background work counts as background work', () => {
  expect(hasBackgroundWork('1 shell')).toBe(true)
  expect(hasBackgroundWork('3 background agents · esc to interrupt')).toBe(true)
  expect(hasBackgroundWork('? for shortcuts')).toBe(false)
  expect(hasBackgroundWork('esc to interrupt')).toBe(false)
})
