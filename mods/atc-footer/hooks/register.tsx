import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

import { cells, formatTokens, hasBackgroundWork, keepTogether, splitHint, tipColor } from './meter'

// Counts measurements, so the line redraws when the context or cost moves.
const measured = atom({ plugin: 'atc-footer', key: 'measured' } as const, 0)

export const register: Register = on => {
  on('session.measure', async ($, e, next) => {
    await update($, measured, n => n + 1)

    return next(e)
  })

  on('ui.render', { component: 'PromptHint' }, async ($, e, next) => {
    if (e.surface !== 'terminal') {
      return next(e)
    }

    await read($, measured)
    const { context, cost } = await $.session.usage()
    const tokens = context.tokens ?? 0
    const { mode, color, rest } = splitHint(e.props.hint)
    const { Box, Text } = $.ui.resolve(e)
    // Background work moves to the next line in a narrow pane, instead of being cut.
    const isKept = hasBackgroundWork(rest)
    const shown = isKept ? keepTogether(rest) : rest

    return (
      <Box flexDirection="column">
        <Text wrap={isKept ? 'wrap' : 'truncate-end'}>
          {mode ? <Text color={color}>{mode}</Text> : null}
          {mode ? <Text dimColor> · </Text> : null}
          <Text color={tipColor(tokens / context.window)}>
            {formatTokens(tokens)}/{formatTokens(context.window)}{' '}
          </Text>
          {cells(tokens / context.window).map(cell => (
            <Text color={cell.color}>{cell.glyph}</Text>
          ))}
          <Text color="success"> ${(cost?.usd ?? 0).toFixed(2)}</Text>
          {shown ? <Text dimColor> · {shown}</Text> : null}
        </Text>
      </Box>
    )
  })
}
