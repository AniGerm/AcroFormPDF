import type { EditorSnapshot } from '../../shared/types'

export class HistoryStack {
  private past: EditorSnapshot[] = []
  private future: EditorSnapshot[] = []
  private limit = 80

  clear(): void {
    this.past = []
    this.future = []
  }

  push(snapshot: EditorSnapshot): void {
    this.past.push(cloneSnapshot(snapshot))
    if (this.past.length > this.limit) this.past.shift()
    this.future = []
  }

  undo(current: EditorSnapshot): EditorSnapshot | null {
    if (!this.past.length) return null
    this.future.push(cloneSnapshot(current))
    return this.past.pop() ?? null
  }

  redo(current: EditorSnapshot): EditorSnapshot | null {
    if (!this.future.length) return null
    this.past.push(cloneSnapshot(current))
    return this.future.pop() ?? null
  }

  get canUndo(): boolean {
    return this.past.length > 0
  }

  get canRedo(): boolean {
    return this.future.length > 0
  }
}

function cloneSnapshot(s: EditorSnapshot): EditorSnapshot {
  return {
    fields: structuredClone(s.fields),
    annotations: structuredClone(s.annotations),
    meta: { ...s.meta },
    pageOrder: s.pageOrder ? [...s.pageOrder] : null,
  }
}
