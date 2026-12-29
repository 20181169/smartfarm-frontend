import { useSearchParams } from 'react-router-dom'
import { useApp } from '../context/useApp'
import { demoEnabled } from '../lib/demoMode'
import FarmingWorkspaceLive from './farming-workspace/FarmingWorkspaceLive'
import FarmingWorkspaceSample from './FarmingWorkspaceSample'
import './FarmingWorkspaceView.css'

export default function FarmingWorkspaceView() {
  const { user, plantId } = useApp()
  const [params] = useSearchParams()
  if (demoEnabled && (user?.source !== 'api' || params.get('mode') === 'sample')) {
    return <FarmingWorkspaceSample />
  }
  if (user?.source !== 'api') return <p>로그인해 주세요.</p>
  return <FarmingWorkspaceLive key={user.userId + ':' + plantId} />
}
