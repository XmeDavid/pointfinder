import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

type Node = { $value?: string } & { [key: string]: Node }

const root = resolve(__dirname, '../../..')
const tokens = JSON.parse(readFileSync(resolve(root, 'design-system/tokens.json'), 'utf8')).color as Node
const css = readFileSync(resolve(__dirname, 'theme.css'), 'utf8')

/** The theme's `--color-*` names with the hex value each one has in that mode. */
function palette(mode: 'light' | 'dark'): Record<string, string> {
  const block = mode === 'light' ? css.slice(css.indexOf('@theme {'), css.indexOf('.dark {')) : css.slice(css.indexOf('.dark {'))
  return Object.fromEntries([...block.matchAll(/--color-([\w-]+):\s*var\(--pf-color-([\w-]+)\)/g)].map(([, name, token]) =>
    [name, token.split('-').reduce((node, key) => node[key], tokens[mode]).$value!.slice(0, 7)]))
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const channel = Number.parseInt(hex.slice(i, i + 2), 16) / 255
    return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrast(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (light + 0.05) / (dark + 0.05)
}

/** WCAG AA for normal text. Players read these outdoors, often in direct sunlight. */
const MINIMUM = 4.5

describe.each(['light', 'dark'] as const)('%s theme text contrast', (mode) => {
  const colors = palette(mode)
  const labels = Object.keys(colors).filter((name) => name.endsWith('-foreground')).map((name) => [name, name.replace(/-foreground$/, '')])
  const mutedText = ['background', 'card', 'muted'].map((surface) => ['muted-foreground', surface])

  it.each([...labels, ...mutedText])('%s is readable on %s', (text, surface) => {
    expect(contrast(colors[text], colors[surface])).toBeGreaterThanOrEqual(MINIMUM)
  })
})
