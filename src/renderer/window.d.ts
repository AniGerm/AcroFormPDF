import type { AcroFormApi } from '../preload/index'

declare global {
  interface Window {
    acroform: AcroFormApi
  }
}

export {}
