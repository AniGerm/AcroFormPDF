import { describe, expect, it } from 'vitest'
import { snapRect } from '../../shared/types'
import { snapFieldPlacement, snapRectToFields } from './fieldSnap'

describe('fieldSnap Fanglinien', () => {
  it('snappt linke Kante an linke Kante eines Nachbarfeldes', () => {
    const moving = { x: 70, y: 500, width: 100, height: 20 }
    const other = { x: 72, y: 600, width: 80, height: 20 }
    const result = snapRectToFields(moving, [other], 4)
    expect(result.rect.x).toBe(72)
    expect(result.guides.some((g) => g.orientation === 'v' && g.position === 72)).toBe(true)
  })

  it('snappt horizontale Position an Nachbarfeld (gleiche linke Kante)', () => {
    const a = { x: 50, y: 300, width: 40, height: 16 }
    const b = { x: 48, y: 200, width: 40, height: 16 }
    const result = snapRectToFields(b, [a], 4)
    expect(result.rect.x).toBe(50)
    expect(result.guides.some((g) => g.orientation === 'v')).toBe(true)
  })

  it('ohne Nachbarn keine Guides', () => {
    const result = snapRectToFields({ x: 10, y: 10, width: 20, height: 10 }, [], 4)
    expect(result.guides).toEqual([])
    expect(result.dx).toBe(0)
  })

  it('snapFieldPlacement kombiniert Kanten- und Raster-Snap', () => {
    const rect = { x: 71, y: 501, width: 40, height: 16 }
    const others = [{ x: 72, y: 600, width: 30, height: 16 }]
    const result = snapFieldPlacement(rect, others, {
      enabled: true,
      tolerance: 4,
      gridSize: 8,
      gridEnabled: true,
      snapRect,
    })
    expect(result.rect.x).toBe(72)
    expect(result.guides.length).toBeGreaterThan(0)
  })
})
