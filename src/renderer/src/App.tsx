import { useEffect, useState } from 'react'
import { useAppShell, type TabId } from './store/appShell'
import BasePlannerView from './views/BasePlannerView'
import CraftingCalculatorView from './views/CraftingCalculatorView'
import CorpRequestsView from './views/CorpRequestsView'
import ShipPlannerView from './views/ShipPlannerView'
import DialogHost from './components/DialogHost'
import SettingsDialog from './components/SettingsDialog'
import BlueprintManager from './components/BlueprintManager'
import PermitManager from './components/PermitManager'
import './App.css'

const TABS: { id: TabId; label: string }[] = [
  { id: 'base-planner', label: 'Base Planner' },
  { id: 'crafting-calculator', label: 'Crafting Calculator' },
  { id: 'corp-requests', label: 'Corp Requests' },
  { id: 'ship-planner', label: 'Ship Planner' }
]

export default function App(): React.JSX.Element {
  const activeTab = useAppShell((s) => s.activeTab)
  const setActiveTab = useAppShell((s) => s.setActiveTab)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [blueprintManagerOpen, setBlueprintManagerOpen] = useState(false)
  const [permitManagerOpen, setPermitManagerOpen] = useState(false)
  const [overlayVisible, setOverlayVisibleState] = useState(false)

  useEffect(() => {
    void window.overlay.isVisible().then(setOverlayVisibleState)
  }, [])

  async function toggleOverlay(): Promise<void> {
    const next = !overlayVisible
    await window.overlay.setVisible(next)
    setOverlayVisibleState(next)
  }

  return (
    <div className="app-shell">
      <nav className="app-tabbar">
        <div className="app-tabbar-brand">Space Craft Toolbox</div>
        <div className="app-tabbar-tabs">
          {TABS.map((tab) => (
            <button
              key={tab.id}
              className={`app-tab${activeTab === tab.id ? ' app-tab--active' : ''}`}
              onClick={() => setActiveTab(tab.id)}
              type="button"
            >
              {tab.label}
            </button>
          ))}
        </div>
        <div className="app-tabbar-icon-group">
          <button
            type="button"
            className={`app-tabbar-settings-btn app-tabbar-labeled-btn${overlayVisible ? ' app-tabbar-settings-btn--active' : ''}`}
            title={overlayVisible ? 'Hide overlay' : 'Show overlay'}
            aria-label="Toggle overlay"
            onClick={() => void toggleOverlay()}
          >
            <span aria-hidden="true">▢</span> Overlay
          </button>
          <button
            type="button"
            className="app-tabbar-settings-btn app-tabbar-labeled-btn"
            title="Manage which character Permits you've earned in-game"
            aria-label="Manage permits"
            onClick={() => setPermitManagerOpen(true)}
          >
            <span aria-hidden="true">🎫</span> Permits
          </button>
          <button
            type="button"
            className="app-tabbar-settings-btn app-tabbar-labeled-btn"
            title="Manage which Blueprint drops you actually own in-game"
            aria-label="Manage blueprints"
            onClick={() => setBlueprintManagerOpen(true)}
          >
            <span aria-hidden="true">📘</span> Blueprints
          </button>
          <button
            type="button"
            className="app-tabbar-settings-btn"
            title="Settings"
            aria-label="Settings"
            onClick={() => setSettingsOpen(true)}
          >
            ⚙
          </button>
        </div>
        <div className="app-tabbar-author">by OldManSutii</div>
      </nav>
      <main className="app-content">
        <div style={{ display: activeTab === 'base-planner' ? 'contents' : 'none' }}>
          <BasePlannerView />
        </div>
        <div style={{ display: activeTab === 'crafting-calculator' ? 'contents' : 'none' }}>
          <CraftingCalculatorView />
        </div>
        <div style={{ display: activeTab === 'corp-requests' ? 'contents' : 'none' }}>
          <CorpRequestsView />
        </div>
        <div style={{ display: activeTab === 'ship-planner' ? 'contents' : 'none' }}>
          <ShipPlannerView />
        </div>
      </main>
      <DialogHost />
      {settingsOpen && <SettingsDialog onClose={() => setSettingsOpen(false)} />}
      {blueprintManagerOpen && <BlueprintManager onClose={() => setBlueprintManagerOpen(false)} />}
      {permitManagerOpen && <PermitManager onClose={() => setPermitManagerOpen(false)} />}
    </div>
  )
}
