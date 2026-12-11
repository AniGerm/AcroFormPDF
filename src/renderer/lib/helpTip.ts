export interface TipRect {
  left: number
  top: number
  right: number
  bottom: number
}

/** Keep a help bubble inside the sidebar/modal instead of the PDF pane. */
export function placeHelpTip(args: {
  anchor: TipRect
  tip: { width: number; height: number }
  bounds: TipRect
  viewport: { width: number; height: number }
  margin?: number
  gap?: number
}): { left: number; top: number } {
  const margin = args.margin ?? 8
  const gap = args.gap ?? 8
  const { anchor, tip, bounds, viewport } = args

  // Grow to the right of the "?" (into the sidebar). Shift left only when the
  // right edge would leave the panel, and never cross the panel's left edge
  // into the page view when the bubble still fits beside that edge.
  let minLeft = bounds.left + margin
  let maxRight = bounds.right - margin
  if (maxRight - minLeft < tip.width) {
    const viewRight = viewport.width - margin
    if (viewRight - minLeft >= tip.width) maxRight = viewRight
    else {
      minLeft = margin
      maxRight = viewRight
    }
  }

  let left = anchor.left
  if (left + tip.width > maxRight) left = maxRight - tip.width
  if (left < minLeft) left = minLeft

  let top = anchor.top - gap - tip.height
  if (top < margin) top = anchor.bottom + gap
  if (top + tip.height > viewport.height - margin) {
    const above = anchor.top - gap - tip.height
    top = above >= margin ? above : Math.max(margin, viewport.height - margin - tip.height)
  }
  return { left, top }
}
