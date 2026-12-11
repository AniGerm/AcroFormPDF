import { describe, expect, it } from 'vitest'
import { placeHelpTip } from './helpTip'

const viewport = { width: 1280, height: 800 }
const sidebar = { left: 960, top: 120, right: 1280, bottom: 800 }

describe('placeHelpTip', () => {
  it('opens into the sidebar instead of over the PDF', () => {
    const pos = placeHelpTip({
      anchor: { left: 978, top: 240, right: 992, bottom: 254 },
      tip: { width: 240, height: 72 },
      bounds: sidebar,
      viewport,
    })
    expect(pos.left).toBeGreaterThanOrEqual(sidebar.left)
    expect(pos.left + 240).toBeLessThanOrEqual(sidebar.right)
    expect(pos.top).toBeLessThan(240)
  })

  it('shifts left inside the sidebar when the mark sits on the right edge', () => {
    const pos = placeHelpTip({
      anchor: { left: 1240, top: 240, right: 1254, bottom: 254 },
      tip: { width: 240, height: 72 },
      bounds: sidebar,
      viewport,
    })
    expect(pos.left).toBeGreaterThanOrEqual(sidebar.left + 8)
    expect(pos.left + 240).toBeLessThanOrEqual(sidebar.right - 8)
  })

  it('flips below the mark when there is no room above', () => {
    const pos = placeHelpTip({
      anchor: { left: 978, top: 4, right: 992, bottom: 18 },
      tip: { width: 200, height: 60 },
      bounds: sidebar,
      viewport,
    })
    expect(pos.top).toBeGreaterThanOrEqual(18)
  })
})
