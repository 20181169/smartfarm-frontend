import { BookOpen, Sprout, Images, NotebookPen, FileCheck2, ShieldAlert } from 'lucide-react'

const tabs = {
  assessment: ['영농계획 평가', ShieldAlert], intro: ['이용 안내', BookOpen], plan: ['영농계획', Sprout], records: ['수행 기록', NotebookPen],
  gallery: ['사진 갤러리', Images], reports: ['보고서', FileCheck2], issues: ['현장 확인', ShieldAlert],
}
export function workspaceTab(params) {
  const tab = params.get('tab')
  if (Object.hasOwn(tabs, tab)) return tab
  return params.has('plan') || params.has('view') ? 'plan' : 'intro'
}

export default function WorkspaceNavigation({ tab, go, reviewer = false }) {
  const steps = ['intro', 'plan', 'records']
  if (!steps.includes(tab)) return null
  return <nav className="fw-tabs" aria-label="영농관리 단계">
    {steps.map((key, index) => {
      const [label, Icon] = tabs[key]
      return <button key={key} type="button"
      aria-current={tab === key ? 'page' : undefined} className={tab === key ? 'active' : ''}
      onClick={() => go(key)}><Icon size={18} aria-hidden="true" /><span>{reviewer ? (key === 'intro' ? '검수 홈' : label) : index + '. ' + label}</span></button>
    })}
  </nav>
}
