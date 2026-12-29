import { Factory, Sprout } from 'lucide-react'
import { WORKSPACES } from '../../lib/workspaceNavigation'

const icons = { farming: Sprout, power: Factory }

export default function WorkspaceSwitcher({ workspace, onChange, disabled }) {
  return <div className="workspace-switcher" role="group" aria-label="업무 영역">
    {Object.entries(WORKSPACES).map(([key, { label }]) => {
      const Icon = icons[key]
      return <button key={key} type="button" className="workspace-switch" aria-pressed={workspace === key}
        disabled={disabled} onClick={() => onChange(key)}>
        <Icon size={18} aria-hidden="true" />
        <span>{label}</span>
      </button>
    })}
  </div>
}
