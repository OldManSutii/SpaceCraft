export interface InventorySnapshot {
  /** ms epoch, when this capture was taken. */
  timestamp: number
  /** itemName -> quantity read off the captured frame. */
  items: Record<string, number>
}

export interface CaptureSource {
  id: string
  name: string
}

export interface OverlayState {
  hydrated: boolean
  /** null = capture-on-demand only, no continuous polling. */
  pollIntervalMs: number | null
  captureSource: CaptureSource | null
  lastSnapshot: InventorySnapshot | null
  setPollIntervalMs: (value: number | null) => void
  setCaptureSource: (source: CaptureSource | null) => void
  setLastSnapshot: (snapshot: InventorySnapshot | null) => void
}
