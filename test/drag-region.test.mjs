import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const source = readFileSync(new URL('../src/client.tsx', import.meta.url), 'utf8')
const built = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')

test('the visible floating panel opts out of Electron native window dragging', () => {
  // Electron collects Window Controls Overlay drag regions geometrically, so being
  // above the host title bar in z-index is not enough to receive pointerdown.
  assert.match(source, /const panelNoDragStyle = \{ WebkitAppRegion: 'no-drag' \} as const/)

  const builtStyle = built.match(/var panelNoDragStyle = ([^;]+);/)?.[1]
  assert.equal(builtStyle, '{ WebkitAppRegion: "no-drag" }')

  const overlay = built.slice(built.indexOf('function TodoOverlay()'), built.indexOf('var overlayMounted'))
  assert.match(overlay, /pointerEvents: "auto",\s*\.\.\.panelNoDragStyle,/)
})

test('the full-viewport host does not disable window dragging outside the panel', () => {
  assert.match(built, /host\.style\.cssText = "position:fixed;inset:0;pointer-events:none;z-index:9999;";/)

  const sourceHost = source.slice(source.indexOf('function ensureOverlayRoot()'), source.indexOf('let subagentBridgeApplied'))
  assert.doesNotMatch(sourceHost, /^ {2}host\.style\.cssText = .*app-region/m)
  assert.doesNotMatch(sourceHost, /host\.style\.cssText = .*panelNoDragStyle/)
})
