import { demoEnabled } from '../../lib/demoMode.js'
import { workspaceForLocation } from '../../lib/workspaceNavigation.js'
import { canRunVision } from '../../lib/uiPolicy.js'
import { isWorkspaceUser, hasPermission, reportReviewStage, ROUTE_PERMISSIONS } from '../../lib/permissions.js'
import {
  LayoutDashboard, Cpu, CalendarDays, FileText,
  Factory, AlertTriangle, Settings, BarChart3, ShieldCheck,
  ClipboardList, ShieldAlert, Video, FileCheck2, Sprout, ClipboardCheck, Images, NotebookPen, BookOpen,
} from 'lucide-react'

const ITEM = {
  farmingWorkspace: {
    to: '/farming-workspace', label: '영농업무', icon: Sprout,
    children: [
      { tab: 'intro', label: '이용 안내', icon: BookOpen },
      { tab: 'plan', label: '영농계획', icon: Sprout },
      { tab: 'records', label: '수행 기록', icon: ClipboardList },
      { tab: 'gallery', label: '사진 보관함', icon: Images, permission: 'vision:read' },
      { tab: 'reports', label: '영농이행 보고서', icon: FileCheck2, permission: 'report:read' },
      { tab: 'issues', label: '현장 확인', icon: ShieldAlert, permission: 'plant:read' },
    ],
  },
  dashboard: { to: '/', label: '현재 상태', icon: LayoutDashboard, end: true },
  equipment: { to: '/equipment', label: '설비 현황', icon: Cpu },
  calendar: { to: '/calendar', label: '발전 달력', icon: CalendarDays },
  report: { to: '/report', label: '발전 보고서', icon: FileText },
  overview: { to: '/overview', label: '발전소 현황', icon: Factory },
  errors: { to: '/errors', label: '오류 내역', icon: AlertTriangle },
  comparison: { to: '/comparison', label: '발전소 비교', icon: BarChart3 },
  agriDashboard: { to: '/oversight', label: '종합대시보드', icon: ShieldCheck },
  siteDetail: { to: '/site-detail', label: '사업장상세', icon: ClipboardList },
  anomalies: { to: '/anomalies', label: '이상징후', icon: ShieldAlert },
  cctv: { to: '/cctv', label: 'CCTV · AI 분석', icon: Video },
  cameraSettings: { to: '/camera-settings', label: '카메라 설정', icon: Video },
  capturePolicies: { to: '/capture-policies', label: '자동 촬영 정책', icon: ClipboardList },
  inspection: { to: '/inspection', label: '현장점검', icon: ClipboardCheck },
  settings: { to: '/settings', label: '설정', icon: Settings },
}

// 관리자 및 조회 계정의 발전소 메뉴 순서
export const NAV_BY_ROLE = {
  admin: [
    ITEM.agriDashboard, ITEM.dashboard, ITEM.equipment, ITEM.calendar, ITEM.report, ITEM.overview,
    ITEM.errors, ITEM.comparison, ITEM.siteDetail, ITEM.anomalies, ITEM.cctv,
    ITEM.settings,
  ],
  official: [
    ITEM.agriDashboard, ITEM.siteDetail, ITEM.anomalies, ITEM.cctv, ITEM.inspection,
    { ...ITEM.dashboard, label: '발전현재' }, ITEM.comparison, ITEM.settings,
  ],
  owner: [
    ITEM.dashboard, ITEM.equipment, ITEM.calendar, ITEM.report, ITEM.overview, ITEM.errors,
    ITEM.comparison, ITEM.cctv, ITEM.settings,
  ],
}

const allowed = (user, item) =>
  [...(ROUTE_PERMISSIONS[item.to] || []), ...(item.permissions || [])].every(code => hasPermission(user, code))

export function hasWorkSidebar(user) {
  return isWorkspaceUser(user) && ['PLANT_OPERATOR', 'INSPECTOR'].includes(user.roleCode)
}

function workMenus(user) {
  const inspector = user.roleCode === 'INSPECTOR'
  const stage = reportReviewStage(user)
  const group = (id, label, icon, entries, expanded = false) => ({
    id, label, icon, expanded, children: entries.filter(item => allowed(user, item)),
  })
  const gallery = { tab: 'gallery', label: '사진 보관함', icon: Images, permissions: ['vision:read'] }
  const notes = { tab: 'issues', label: '현장 메모', icon: NotebookPen, permissions: ['plant:read'] }
  const plan = { tab: 'plan', label: '영농계획', icon: Sprout, permissions: ['farming_plan:read'] }
  const records = { tab: 'records', label: '수행 기록', icon: ClipboardList, permissions: ['farming_activity:read'] }
  const reports = { tab: 'reports', label: '영농이행 보고서', icon: FileCheck2, permissions: ['report:read'] }
  const assessment = { tab: 'assessment', label: '영농계획 평가', icon: ClipboardCheck, permissions: ['farming_plan:read', 'farming_assessment:read'] }
  const farming = group('farming', inspector ? '영농 검수' : '영농업무', Sprout, inspector ? [
    { ...records, label: '수행 기록 검토', permissions: [...records.permissions, 'farming_activity:review'], count: 'records' },
    gallery,
    assessment,
    { ...reports, label: '보고서 검토·서명', permissions: [...reports.permissions, 'report:review'], count: 'reports' },
  ] : [
    { tab: 'intro', label: '이용 안내', icon: BookOpen }, plan, records, gallery,
    ...(hasWorkSidebar(user) ? [] : [assessment]), stage === 'final' ? { ...reports, label: '보고서 최종 승인', count: 'reports' } : reports, ...(user.source === 'preview' ? [] : [notes]),
  ], true)
  const cameras = group('camera', '카메라 관리', Video, [
    ...(canRunVision(user) ? [{ ...ITEM.cctv, label: 'CCTV · AI 분석' }] : []), ITEM.cameraSettings, ITEM.capturePolicies,
  ], true)
  const plants = group('plant', inspector ? '발전소 조회' : '발전소 업무', Factory, [
    { ...ITEM.dashboard, label: inspector ? '발전 현황' : '현재 상태' },
    ...(inspector ? [] : [
      { ...ITEM.equipment, label: '설비 현황' }, { ...ITEM.calendar, label: '발전 달력' },
      { ...ITEM.report, label: '발전 보고서' },
    ]),
    { ...ITEM.comparison, label: '발전소 비교' },
    ...(inspector ? [] : [{ ...ITEM.errors, label: '오류 내역' }]),
  ], true)
  return [
    ...(inspector ? [{ ...ITEM.agriDashboard, label: '검수 대시보드' }] : []),
    { ...farming, to: ITEM.farmingWorkspace.to },
    ...(inspector ? [] : [cameras]),
    ...(hasPermission(user, 'plant:read') ? [plants] : []),
    ...(inspector ? [notes] : []), ITEM.settings,
  ].filter(item => item.children ? item.children.length > 0 : allowed(user, item))
}

function allNavigationItems(user, menuRole, sample = false) {
  const ordered = NAV_BY_ROLE[menuRole] || NAV_BY_ROLE.owner
  if (!isWorkspaceUser(user)) return [ITEM.farmingWorkspace, ...ordered.filter(item => allowed(user, item))]
  const work = workMenus(user)
  const entries = hasWorkSidebar(user) ? work : [
    ...work.filter(item => item.id === 'farming'),
    ...[ITEM.agriDashboard, ITEM.cameraSettings, ITEM.capturePolicies, ...ordered, ITEM.siteDetail, ITEM.anomalies]
      .filter((item, i, all) => all.indexOf(item) === i && allowed(user, item) && (item !== ITEM.cctv || canRunVision(user)))
      .map(item => item === ITEM.cctv ? { ...item, label: 'CCTV · AI 분석' } : item),
  ]
  const cameraLinks = entries.filter(item => [ITEM.cctv.to, ITEM.cameraSettings.to, ITEM.capturePolicies.to].includes(item.to))
  const grouped = cameraLinks.length ? [
    ...entries.filter(item => !cameraLinks.includes(item) && item !== ITEM.settings),
    { id: 'camera', label: '카메라 관리', icon: Video, expanded: true, children: cameraLinks },
    ITEM.settings,
  ] : entries
  if (user.source === 'preview') return grouped.filter(item => item !== ITEM.settings)
  if (demoEnabled && sample) return grouped.filter(item => !item.tab).map(item => item.id === 'farming'
    ? { ...ITEM.farmingWorkspace, label: '샘플 시연', expanded: true } : item)
  return grouped
}

// Settings is shared. Group IDs preserve the existing menu/role structure.
export function navigationItems(user, menuRole, sample = false, workspace = 'farming') {
  return allNavigationItems(user, menuRole, sample).filter(item => {
    if (!demoEnabled && [ITEM.siteDetail.to, ITEM.anomalies.to, ITEM.inspection.to].includes(item.to)) return false
    if (item.to === '/settings') return true
    if (item.id === 'plant') return workspace === 'power'
    if (item.id === 'camera' || item.tab) return workspace === 'farming'
    return workspaceForLocation(item.to) === workspace
  })
}
