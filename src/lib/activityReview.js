import { planActivityIssues } from './workflow.js'

export function canConfirmActivity(activity, hasPermission) {
  return activity?.status === 'draft' && !!activity.updated_at &&
    Array.isArray(activity.evidence) && activity.evidence.length > 0 &&
    activity.evidence.every(photo => photo.analysis_id) &&
    (activity.evidence_count == null || activity.evidence_count === activity.evidence.length) &&
    hasPermission('vision:read') && (!activity.plan_id || hasPermission('farming_match:update'))
}

export async function reviewActivity(activity, status, comment, review, hasPermission) {
  if (!hasPermission('farming_activity:review') || !activity?.event_id || activity.status !== 'draft' || !activity.updated_at) {
    throw new Error('검토 권한과 제출 기록의 최신 상태를 확인해 주세요.')
  }
  const reason = comment.trim()
  if (!['confirmed', 'cancelled'].includes(status) || (status === 'cancelled' && !reason) || reason.length > 2000) {
    throw new Error('검토 결과와 반려 사유를 확인해 주세요.')
  }
  if (status === 'confirmed' && !canConfirmActivity(activity, hasPermission)) {
    throw new Error('제출 사진과 검토 권한을 확인해 주세요.')
  }
  try {
    await review(activity.event_id, { status, expected_updated_at: activity.updated_at, comment: reason || null })
  } catch (error) {
    if (error.status !== 409) throw error
    const conflict = new Error(error.message + ' · 최신 일지와 증빙을 확인한 뒤 검토 결과를 다시 선택해 주세요.')
    conflict.status = 409
    throw conflict
  }
}

// Legacy endpoints commit separately. Re-read uncertain writes instead of blindly
// repeating approval; an already confirmed activity can retry only its plan link.
export async function confirmActivityAndLink({ eventId, planId, comment }, api) {
  let activity = await api.getActivity(eventId)
  if (activity.plan_id) throw new Error('제출 계획이 있는 일지입니다. 상세를 새로 조회한 뒤 검토해 주세요.')
  if (!['draft', 'confirmed'].includes(activity.status)) throw new Error('활동 상태가 변경되었습니다. 새로 조회해 주세요.')
  if (activity.evidence?.some(evidence => evidence.vision_status !== 'confirmed')) throw new Error('현재 확정되지 않은 AI 증빙이 있습니다. 증빙 검토 상태를 먼저 확인해 주세요.')
  if (planId) {
    const plan = await api.getPlan(planId)
    const issues = planActivityIssues(plan, activity)
    if (issues.length) throw new Error(issues.join('\n'))
  }
  if (activity.status === 'draft') {
    try {
      await api.confirm(eventId, { status: 'confirmed', comment: comment || null })
      activity = { ...activity, status: 'confirmed' }
    } catch (error) {
      // A timeout can occur after the server committed. Verify before continuing.
      let latest
      try { latest = await api.getActivity(eventId) } catch { throw error }
      if (latest.status !== 'confirmed') throw error
      activity = latest
    }
  }
  if (!planId) return { activity, linked: false }
  try {
    const existing = await api.getMatches(planId)
    if (!existing.some(m => m.event_id === eventId)) {
      try { await api.link(planId, { event_id: eventId, comment: comment || null }) }
      catch (error) {
        // The link may also have committed before the response was lost.
        const latest = await api.getMatches(planId)
        if (!latest.some(m => m.event_id === eventId)) throw error
      }
    }
    return { activity, linked: true, planId }
  } catch (cause) {
    const error = new Error(`활동 확정은 완료되었습니다. 계획 연결 결과를 확인한 뒤 ‘계획 연결 다시 시도’를 눌러 주세요.\n${cause.message || ''}`)
    error.activityConfirmed = true
    throw error
  }
}
