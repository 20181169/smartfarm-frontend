import {
  apiAssessmentSummary, apiDashboardOverview, apiPlantLive, apiReportApproval,
  apiReportArchiveItems, apiReviewQueueActivities, apiTelemetryHistory, mapInverterTelemetry,
} from './api.js'
import { hasPermission } from './permissions.js'
import { actionableStage } from './reportApproval.js'
import { workflowDate } from './workflow.js'

export const queueLabels = {
  draft: '영농활동 검토 대기',
  pending_review: '보고서 검토 대기',
  pending_final_approval: '보고서 최종 승인 대기',
}

export const reportStatusLabels = {
  pending_review: '검토 대기',
  pending_final_approval: '최종 승인 대기',
  review_rejected: '1차 검토 반려',
  final_rejected: '최종 승인 반려',
  approved: '승인 완료',
}

export async function inBatches(items, signal, load) {
  const results = []
  for (let index = 0; index < items.length; index += 4) {
    signal.throwIfAborted()
    const batch = await Promise.all(items.slice(index, index + 4).map(load))
    results.push(...batch)
  }
  signal.throwIfAborted()
  return results
}

function requireUnique(items, key) {
  if (new Set(items.map(item => item[key])).size !== items.length) {
    throw new Error('발전소별 목록에 중복된 기록이 있습니다.')
  }
}

async function pendingActivities(plants, user, signal) {
  const pages = await inBatches(plants, signal, plant => apiReviewQueueActivities(plant.id, signal))
  const activities = pages.flat()
  requireUnique(activities, 'event_id')
  if (activities.some(item => !['draft', 'cancelled', 'confirmed'].includes(item.status))) {
    throw new Error('활동 검토 상태를 확인할 수 없습니다.')
  }
  const canReview = hasPermission(user, 'farming_activity:review')
  return activities.filter(activity => activity.status === 'draft').map(activity => ({
    ...activity,
    actionable: canReview && !!activity.updated_at && activity.evidence_count > 0 &&
      hasPermission(user, 'vision:read') && (!activity.plan_id || hasPermission(user, 'farming_match:update')),
  }))
}

export async function loadReportIndex(plants, signal) {
  const pages = await inBatches(plants, signal, async plant => {
    const reports = await apiReportArchiveItems(plant.id, signal)
    return reports.map(report => ({ ...report, plantName: plant.name }))
  })
  const reports = pages.flat()
  requireUnique(reports, 'report_id')
  return inBatches(reports, signal, async report => {
    try {
      const history = await apiReportApproval(report.report_id, signal)
      const status = history?.workflow_status
      if (history?.report_id !== report.report_id || !Object.hasOwn(reportStatusLabels, status) ||
        (status === 'pending_final_approval' && history.review?.decision !== 'approved')) {
        return { ...report, history: null }
      }
      return { ...report, history }
    } catch {
      signal.throwIfAborted()
      return { ...report, history: null }
    }
  })
}

async function pendingReports(plants, user, signal) {
  const reports = await loadReportIndex(plants, signal)
  if (reports.some(report => !report.history)) throw new Error('보고서 검토 상태를 확인할 수 없습니다.')
  return reports.filter(report => Object.hasOwn(queueLabels, report.history.workflow_status)).map(report => ({
    ...report,
    status: report.history.workflow_status,
    actionable: !!actionableStage(user, report, report.history),
  }))
}

// 실패한 조회는 해당 업무만 집계에서 제외하고 다른 업무는 계속 표시한다.
export async function loadQueues(plants, user, signal, filter) {
  const readActivities = hasPermission(user, 'farming_activity:read') && (!filter || filter === 'draft')
  const readReports = hasPermission(user, 'report:read') && filter !== 'draft'
  const [activities, reports] = await Promise.allSettled([
    readActivities ? pendingActivities(plants, user, signal) : null,
    readReports ? pendingReports(plants, user, signal) : null,
  ])
  signal.throwIfAborted()
  return {
    draft: activities.value ?? null,
    pending_review: reports.value?.filter(report => report.status === 'pending_review') ?? null,
    pending_final_approval: reports.value?.filter(report => report.status === 'pending_final_approval') ?? null,
    failed: activities.status === 'rejected' || reports.status === 'rejected',
  }
}

export function activitySummary(data, plantId) {
  const total = data?.total_plans
  const fulfilled = data?.assessment_counts?.fulfilled
  if (data?.plant_id !== plantId || !Number.isInteger(total) || !Number.isInteger(fulfilled) ||
      fulfilled < 0 || total < fulfilled) return null
  return { total, fulfilled }
}

export const conditionLabels = { normal: '정상', warning: '주의', error: '이상', unknown: '미확인' }

function farmingCondition(summary, farming, pending) {
  const counts = summary?.assessment_counts
  if (farming && counts.not_fulfilled > 0) return { level: 'error', label: '미이행 판정' }
  if (pending > 0) return { level: 'warning', label: '검토 대기 ' + pending + '건' }
  if (!farming) return { level: 'unknown', label: '평가 미확인' }
  if (counts.unable_to_determine > 0 || counts.unassessed_review_required > 0 || summary.phase_counts?.review_required > 0) {
    return { level: 'warning', label: '확인 필요' }
  }
  if (!farming.total) return { level: 'unknown', label: '계획 없음' }
  if (pending == null || !['not_fulfilled', 'unable_to_determine', 'unassessed_review_required'].every(key => counts[key] === 0)) {
    return { level: 'unknown', label: '확인 자료 부족' }
  }
  return { level: 'normal', label: '정상' }
}

export function plantCondition(row, pending) {
  const power = {
    level: { '계측 중': 'normal', '수집 장애': 'error', '수신 지연': 'warning', '계측 누락': 'warning' }[row.status] || 'unknown',
    label: row.status,
  }
  const farming = farmingCondition(row.summary, row.farming, pending)
  const level = ['error', 'warning', 'unknown', 'normal'].find(key => key === power.level || key === farming.level)
  return { power, farming, level }
}

export function powerStatus(overview, live, failed) {
  if (failed) return '조회 실패'
  if (overview?.devices?.inverters === 0) return '장비 미등록'
  if (['ERROR', 'DOWN'].includes(overview?.collector_health?.overall_status)) return '수집 장애'
  if (!live) return '미제공'
  if (!live.inverters.length) return '계측 없음'
  if (overview?.devices?.inverters > live.inverters.length) return '계측 누락'
  if (live.inverters.some(iv => iv.stale || iv.noResponse)) return '수신 지연'
  if (live.inverters.some(iv => iv.noMeasurement || iv.powerKw == null)) return '계측 없음'
  return '계측 중'
}

export async function loadPlantStatus(plants, user, signal) {
  const today = workflowDate()
  const from = today.slice(0, 4) + '-01-01'
  return inBatches(plants, signal, async plant => {
    const [overview, live, summary] = await Promise.allSettled([
      hasPermission(user, 'dashboard:read') ? apiDashboardOverview(plant.id, { signal }) : null,
      hasPermission(user, 'telemetry:read') ? apiPlantLive(plant.id, signal) : null,
      hasPermission(user, 'farming_assessment:read') ? apiAssessmentSummary(plant.id, from, today, signal) : null,
    ])
    const info = overview.value?.plant?.plant_id === plant.id ? overview.value : null
    const failed = overview.status === 'rejected' || live.status === 'rejected' || (overview.value && !info)
    const status = powerStatus(info, live.value, failed)
    const farming = activitySummary(summary.value, plant.id)
    const farmingFailed = summary.status === 'rejected' || (summary.value && !farming)
    const power = status === '계측 중' ? live.value.currentPowerKw : null
    const daily = status === '계측 중' && !live.value.todayGenPartial ? live.value.todayGenKwh : null
    return { plant, info, live: live.value, status, power, daily, farming, farmingFailed, summary: summary.value }
  })
}

export async function loadPowerHistory(plantId, deviceId, signal) {
  const history = await apiTelemetryHistory('inverter', plantId, { deviceId, rangeMinutes: 60, signal })
  if (!Array.isArray(history?.items) || (history.plant_id && history.plant_id !== plantId)) {
    throw new Error('발전 출력 이력을 확인할 수 없습니다.')
  }
  return history.items.map(mapInverterTelemetry)
    .filter(row => row.deviceId === deviceId && Number.isFinite(Date.parse(row.measuredAt)) && !row.stale && !row.noMeasurement && row.powerKw != null)
    .sort((a, b) => new Date(a.measuredAt) - new Date(b.measuredAt))
}
