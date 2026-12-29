import { Link, useSearchParams } from 'react-router-dom'
import { useApp } from '../context/useApp'
import { apiCameraRuntime } from '../lib/api'
import { farmingPath } from '../lib/farmingRoutes'
import { workflowPath } from '../lib/workflow'
import { QueryStatus, useWorkflowQuery } from './WorkflowUI'
import './CameraWorkflow.css'

export function PlanSummary({ plan }) {
  if (!plan) return null
  return <div className="workflow-plan-context">
    <strong>{plan.title}</strong><span>{plan.planned_start_date} ~ {plan.planned_end_date}</span>
    <Link className="fw-button" to={farmingPath('plan', { plan: plan.plan_id })}>계획 상세</Link>
  </div>
}
export function useCameraScope() {
  const { user, plant, plantId, hasPermission } = useApp()
  const [params, setParams] = useSearchParams()
  return { plantId: plant?._backend && hasPermission('plant:read') ? plantId : '', params, setParams, user, hasPermission }
}
export function CameraScope({ scope }) {
  const { refreshBackend } = useApp()
  return scope.plantId ? null : <section className="card camera-scope">
    <p role="status">선택 가능한 발전소를 확인해 주세요.</p>
    <button className="fw-button" onClick={refreshBackend}>발전소 조회 재시도</button>
  </section>
}
export function cameraSettingsPath(plantId, cameraId, planId) {
  const path = workflowPath('/camera-settings', { plantId, planId })
  return `${path}${path.includes('?') ? '&' : '?'}camera=${encodeURIComponent(cameraId)}`
}
export function RuntimeStatus({ cameraId, plantId, planId, onOpen }) {
  const { user, hasPermission } = useApp()
  const readable = hasPermission('camera_runtime:read')
  const runtime = useWorkflowQuery(async signal => {
    if (!readable || !cameraId) return undefined
    try { return await apiCameraRuntime(cameraId, signal) } catch (e) { if (e.status === 404) return null; throw e }
  }, [cameraId, readable, user?.userId])
  if (!readable || !cameraId) return null
  return <div className="camera-runtime-status"><QueryStatus state={runtime} />{!runtime.loading && !runtime.error && <>
    <span>{runtime.data ? `접속 설정됨 · ${runtime.data.enabled ? '설정 사용' : '설정 비활성'}` : '접속 미설정 · 자동 촬영 전에 설정이 필요합니다.'}</span>
    {onOpen ? <button className="icon-btn" type="button" onClick={() => onOpen(cameraId)}>접속 설정 보기</button> : <Link to={cameraSettingsPath(plantId, cameraId, planId)}>접속 설정 보기</Link>}
  </>}</div>
}
