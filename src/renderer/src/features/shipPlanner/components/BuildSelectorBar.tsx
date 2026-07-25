import { useState } from 'react'
import { useShipPlannerStore } from '../store'
import PromptDialog from '../../../components/PromptDialog'
import { confirmDialog } from '../../../lib/nativeDialogs'

type PromptAction = 'create' | 'rename'

export default function BuildSelectorBar(): React.JSX.Element {
  const builds = useShipPlannerStore((s) => s.builds)
  const activeBuildId = useShipPlannerStore((s) => s.activeBuildId)
  const switchBuild = useShipPlannerStore((s) => s.switchBuild)
  const createBuild = useShipPlannerStore((s) => s.createBuild)
  const renameBuild = useShipPlannerStore((s) => s.renameBuild)
  const deleteBuild = useShipPlannerStore((s) => s.deleteBuild)
  const clearBuild = useShipPlannerStore((s) => s.clearBuild)
  const activeBuild = builds[activeBuildId]

  const [promptAction, setPromptAction] = useState<PromptAction | null>(null)

  function handlePromptSubmit(name: string): void {
    if (promptAction === 'create') createBuild(name)
    else if (promptAction === 'rename') renameBuild(name)
    setPromptAction(null)
  }

  async function handleDelete(): Promise<void> {
    const isOnly = Object.keys(builds).length <= 1
    const message = isOnly
      ? `Delete "${activeBuild.name}"? It's your only ship build — a fresh blank one will be created in its place.`
      : `Delete the ship build "${activeBuild.name}"? This can't be undone.`
    if (await confirmDialog(message)) deleteBuild()
  }

  async function handleClear(): Promise<void> {
    if (Object.keys(activeBuild.pieces).length === 0) return
    if (await confirmDialog('Clear every hull piece from this build?')) clearBuild()
  }

  return (
    <div className="ship-selector-bar">
      <select value={activeBuildId} onChange={(e) => switchBuild(e.target.value)} aria-label="Active ship build">
        {Object.entries(builds).map(([id, build]) => (
          <option key={id} value={id}>
            {build.name}
          </option>
        ))}
      </select>
      <button type="button" className="btn" onClick={() => setPromptAction('create')}>
        + New
      </button>
      <button type="button" className="btn" onClick={() => setPromptAction('rename')}>
        Rename
      </button>
      <button type="button" className="btn" onClick={handleDelete}>
        Delete
      </button>
      <button type="button" className="btn" onClick={handleClear}>
        Clear build
      </button>

      {promptAction === 'create' && (
        <PromptDialog title="New ship build" confirmLabel="Create" defaultValue="" onSubmit={handlePromptSubmit} onCancel={() => setPromptAction(null)} />
      )}
      {promptAction === 'rename' && (
        <PromptDialog title="Rename ship build" confirmLabel="Rename" defaultValue={activeBuild.name} onSubmit={handlePromptSubmit} onCancel={() => setPromptAction(null)} />
      )}
    </div>
  )
}
