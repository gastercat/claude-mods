import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, ThemeMessageRule, ThemeSetArgs } from 'claude-code'

import type { Veil } from '../types'

const PANE = 'clawd-veil'
const STORE_KEY = 'veil'
const TEXT = '#f4f1ea'

/** The swatches the palette offers. The Claude ones are close to the desktop app's own dark grays. */
const PRESETS: readonly { name: string; color: string }[] = [
  { name: 'Claude 深色', color: '#262624' },
  { name: 'Claude 側欄', color: '#1f1e1d' },
  { name: 'Claude 輸入框', color: '#30302e' },
  { name: '石墨灰', color: '#3a3f4a' },
  { name: '夜空藍', color: '#1b2236' },
  { name: '純黑', color: '#000000' },
]
const OPACITIES = [0.7, 0.75, 0.8, 0.85, 0.9, 0.95, 1] as const
const DEFAULT_VEIL: Veil = { color: '#1b2236', opacity: 0.7 }

const veil = atom({ plugin: 'clawd-readable-text', key: 'veil' } as const, DEFAULT_VEIL, { shape: 'veil-1' })

// The look another mod last asked for, before this mod added the veil: set again to
// show a new color. Lost on a reload, until that mod sets its look again.
let lastLook: ThemeSetArgs | undefined
let isActive = false

function luminance(hex: string): number {
  const ch = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
  const [r, g, b] = ch.map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)) as [number, number, number]
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** The text's contrast on the veil at its worst: over white, which a backdrop may show behind it. */
function worstContrast(v: Veil): number {
  const mixed = [1, 3, 5]
    .map(i => Math.round(v.opacity * parseInt(v.color.slice(i, i + 2), 16) + (1 - v.opacity) * 255))
    .map(n => n.toString(16).padStart(2, '0'))
    .join('')
  return (luminance(TEXT) + 0.05) / (luminance(`#${mixed}`) + 0.05)
}

/** The app drops a rule under 3:1, so raise the opacity until the veil clears it with a margin. */
function readable(v: Veil): Veil {
  const pick = OPACITIES.find(o => o >= v.opacity && worstContrast({ ...v, opacity: o }) >= 3.3)
  return { ...v, opacity: pick ?? 1 }
}

function hexOf(v: Veil): `#${string}` {
  return `${v.color as `#${string}`}${Math.round(v.opacity * 255).toString(16).padStart(2, '0')}`
}

function replyRule(v: Veil): ThemeMessageRule {
  return { backgroundColor: hexOf(v), color: TEXT, radius: 12, paddingX: 14, paddingY: 10 }
}

/** Adds the veil to a look with a backdrop and unboxed replies; a look that styles them keeps its own. */
function withVeil(look: ThemeSetArgs, v: Veil): ThemeSetArgs {
  if (look.backdrop === undefined || look.style?.AssistantMessage !== undefined) {
    return look
  }
  return { ...look, style: { ...look.style, AssistantMessage: replyRule(v) } }
}

async function choose($: EngineInterface, change: (v: Veil) => Veil): Promise<void> {
  const next = readable(change(await read($, veil)))
  await update($, veil, () => next)
  await $.store.set(STORE_KEY, next)
  if (lastLook !== undefined) {
    await $.theme.set(withVeil(lastLook, next))
  }
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const saved = (await $.store.get(STORE_KEY)) as Veil | undefined
    if (saved !== undefined && /^#[0-9a-f]{6}$/i.test(saved.color) && typeof saved.opacity === 'number') {
      await update($, veil, () => readable(saved))
    }
    await $.command.register({ name: 'clawd-veil', description: 'Pick the color behind Claude\'s replies over the Clawd backdrop' })

    return next(e)
  })

  on('command.run', { command: 'clawd-veil' }, async $ => {
    await $.ui.open({ id: PANE, title: '文字底色' })

    return { text: lastLook === undefined ? '調色盤已開啟。選色後若沒變化，執行 /clawd-theme off 再 /clawd-theme on。' : '調色盤已開啟。' }
  })

  // Rewrites another mod's $.theme.set on its way down, so the theme stays whole.
  on('theme.set', async ($, e, next) => {
    if (e.backdrop !== undefined && e.style?.AssistantMessage === undefined) {
      lastLook = e
    }
    const patched = withVeil(e, await read($, veil))
    if (patched === e) {
      return next(e)
    }
    try {
      return await next(patched)
    } catch (error) {
      $.ui.log(`clawd-readable-text: ${String(error)}`)
      return next(e)
    }
  })

  on('theme.clear', ($, e, next) => {
    isActive = false
    lastLook = undefined
    return next(e)
  })

  // Only watches: the backdrop's own mod draws it.
  on('ui.render', { component: 'Backdrop' }, ($, e, next) => {
    isActive = true
    return next(e)
  })

  // Tool results, such as a diff, have no style part: wrap the result in the same veil.
  on('ui.render', { component: 'ToolResult' }, async ($, e, next) => {
    if (!isActive || (e.surface !== 'desktop' && e.surface !== 'mobile')) {
      return next(e)
    }
    const { Box } = $.ui.resolve(e)
    return (
      <Box backgroundColor={hexOf(await read($, veil))} padding={1}>
        {await next(e)}
      </Box>
    )
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Button } = $.ui.resolve(e)
    const v = await read($, veil)
    const lowest = readable({ ...v, opacity: 0 }).opacity

    return (
      <Box flexDirection="column" gap="md" padding={1}>
        <Box backgroundColor={hexOf(v)} padding={1}>
          <Text color={TEXT}>{`預覽：${v.color}，不透明度 ${Math.round(v.opacity * 100)}%`}</Text>
        </Box>
        <Text weight="semibold">顏色</Text>
        <Box flexDirection="column" gap="xs">
          {PRESETS.map(p => (
            <Box key={`row-${p.color}`} flexDirection="row" gap="sm" alignItems="center">
              <Box backgroundColor={p.color} width={3} height={1} />
              <Button
                key={p.color}
                label={`${p.color === v.color ? '● ' : ''}${p.name}`}
                plain
                onPress={() => choose($, cur => ({ ...cur, color: p.color }))}
              />
            </Box>
          ))}
        </Box>
        <Text weight="semibold">不透明度</Text>
        <Box flexDirection="row" flexWrap="wrap" gap="xs">
          {OPACITIES.map(o => (
            <Button
              key={`o-${o}`}
              label={`${o === v.opacity ? '● ' : ''}${Math.round(o * 100)}%`}
              plain
              dimColor={o < lowest}
              onPress={() => choose($, cur => ({ ...cur, opacity: o }))}
            />
          ))}
        </Box>
        <Text dimColor size="caption">
          {`這個顏色最低 ${Math.round(lowest * 100)}%：再透明，文字對比會低於 App 的門檻，底色就不會畫。`}
        </Text>
      </Box>
    )
  })
}
