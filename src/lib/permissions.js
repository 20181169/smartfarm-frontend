// UI hints only. API authorization and plant/region scope remain server-owned.
const oversightRoles = new Set(['INSPECTOR', 'ADMINISTRATIVE_ADMIN', 'CENTRAL_ADMIN', 'VIEWER'])
const restrictedActions = new Set([
  'farming_activity:create', 'farming_activity:update', 'farming_plan:create',
  'farming_plan:update', 'farming_plan:cancel', 'farming_assessment:update',
  'report:generate', 'vision:run', 'vision:review',
])

export function isWorkspaceUser(user) {
  return user?.source === 'api' || user?.source === 'preview'
}

export function usesActivityReview(user) {
  return isWorkspaceUser(user) && oversightRoles.has(user.roleCode)
}

export function hasPermission(user, permission) {
  if (usesActivityReview(user) && restrictedActions.has(permission)) return false
  if (permission === 'farming_activity:review' && user?.roleCode !== 'INSPECTOR') return false
  return isWorkspaceUser(user) && Array.isArray(user.permissions) && user.permissions.includes(permission)
}

export function currentUser(me) {
  if (!me?.user_id || !me.role_code) throw new Error('로그인 계정 정보를 확인할 수 없습니다.')
  const permissionsLoaded = Array.isArray(me?.permissions) && me.permissions.every((p) => typeof p === 'string')
  return {
    userId: me.user_id, email: me.email, name: me.name,
    roleId: me.role_id, roleCode: me.role_code, roleName: me.role_name, level: me.level,
    source: 'api', permissionsLoaded,
    permissions: permissionsLoaded ? [...new Set(me.permissions)] : [],
  }
}

export function reportReviewStage(user) {
  if (!hasPermission(user, 'report:read')) return null
  if (user.roleCode === 'INSPECTOR' && hasPermission(user, 'report:review')) return 'review'
  if (user.roleCode === 'ADMINISTRATIVE_ADMIN' && hasPermission(user, 'report:final_approve')) return 'final'
  return null
}

export function canOpenReportReview(user) {
  return !!reportReviewStage(user)
}

// Requirements describe each screen, never a role-to-permission matrix.
export const ROUTE_PERMISSIONS = {
  '/my-compliance': ['farming_activity:read'],
  '/oversight': ['plant:read'],
  '/site-detail': ['farming_plan:read'],
  '/anomalies': ['farming_activity:read'],
  '/inspection': ['farming_activity:review'],
  '/cctv': ['vision:read'],
  '/camera-settings': ['camera_runtime:read'],
  '/capture-policies': ['camera_capture:read'],
  '/plan-assessment': ['farming_plan:read', 'farming_assessment:read'],
  '/compliance-report': ['report:read'],
}
