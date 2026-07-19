export interface CorpRequestItem {
  id: string
  name: string
  needed: number
}

export interface CorpRequestRewards {
  currency: number
  tokens: number
  /** 'LP' for weekly requests, 'RP' for repeatable ones. Defaults to 'LP'. */
  tokenLabel?: string
  xp: number
}

export interface CorpRequestDef {
  id: string
  title: string
  color: string
  /** Default-only: seeds state.active on first load. */
  active: boolean
  /** Default-only: seeds state.location on first load. */
  locations: string[]
  repeatable?: boolean
  level?: number
  rewards?: CorpRequestRewards
  items: CorpRequestItem[]
}

export interface LocationDef {
  id: string
  label: string
}

export interface CorpRequestsState {
  /** ms epoch, next weekly reset. */
  deadline: number
  /** itemId -> delivered qty (weekly items only, shared across every location that item renders in). */
  delivered: Record<string, number>
  /** reqId -> active/inactive. */
  active: Record<string, boolean>
  /** reqId -> array of location ids the request is active in. */
  location: Record<string, string[]>
  /** locationId -> collapsed state. */
  uiCollapsed: Record<string, boolean>
  /** User-imported requests (e.g. via the screenshot-import tool) — kept separate from the
   *  bundled, hand-curated REQUESTS list in data.ts since that's static source code. */
  customRequests: CorpRequestDef[]
}
