import { isWorkspaceUser } from '../../lib/permissions.js'
import { demoEnabled } from '../../lib/demoMode'
import { useEffect } from 'react'
import { Navigate, useSearchParams } from 'react-router-dom'
import { useApp } from '../../context/useApp'
import { workspaceDestination } from '../../lib/farmingRoutes'
import { canRunVision } from '../../lib/uiPolicy'
import CctvEvidenceView from '../CctvEvidenceView'
import FarmingWorkspaceView from '../FarmingWorkspaceView'

export function WorkspaceRedirect({ tab }) {
  const [params] = useSearchParams()
  return <Navigate replace to={workspaceDestination(tab, params)} />
}

// Resolve incoming plant-specific links against the signed-in user's plant
// list before mounting any view that might query or mutate a different plant.
export default function FarmingEntry({ camera = false, children }) {
  const { user, plant, backendPlants, plantId, selectPlant, restoringSession, refreshBackend } = useApp()
  const [params, setParams] = useSearchParams()
  const requested = params.get('plant')
  const live = isWorkspaceUser(user) && (user.source === 'preview' || camera || !demoEnabled || params.get('mode') !== 'sample')
  const permitted = backendPlants.some(p => p.id === requested)
  useEffect(() => {
    if (live && requested && requested !== plantId && permitted) selectPlant(requested)
  }, [live, requested, plantId, permitted, selectPlant])
  if (restoringSession) return <p role="status">로그인 정보를 확인하고 있습니다.</p>
  if (live && requested && requested !== plantId) {
    if (permitted) return <p role="status">선택한 발전소를 불러오고 있습니다.</p>
    if (!backendPlants.length) return <section className="fw-panel"><p role="status">접근 가능한 발전소를 확인하고 있습니다.</p>
      <button className="fw-button" onClick={refreshBackend}>발전소 조회 재시도</button></section>
    return <section className="fw-panel"><p role="alert">이 링크의 발전소에 접근할 수 없습니다.</p>
      <button className="fw-button" onClick={() => setParams(camera ? {} : { tab: 'start' }, { replace: true })}>현재 발전소로 이동</button></section>
  }
  if (children) return <div key={user.userId + '/' + plantId}>{children}</div>
  if (camera) {
    if (!canRunVision(user) || params.has('evidence') || params.get('view') === 'history') return <WorkspaceRedirect tab="gallery" />
    if (!plant?._backend) return <section className="fw-panel"><p>분석할 발전소를 확인해 주세요.</p>
      <button className="fw-button" onClick={refreshBackend}>발전소 조회 재시도</button></section>
    return <CctvEvidenceView key={user.userId + '/' + plantId} />
  }
  if (live && params.get('tab') === 'records' && params.get('view') === 'assess') return <WorkspaceRedirect tab="assessment" />
  return <FarmingWorkspaceView />
}
