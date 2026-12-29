import { hasPermission, reportReviewStage, canOpenReportReview, ROUTE_PERMISSIONS } from '../../lib/permissions'
import {
  LayoutDashboard, Cpu, CalendarDays, FileText,
  Factory, AlertTriangle, Settings, BarChart3, ShieldCheck,
  ClipboardList, ShieldAlert, Video, FileCheck2, Sprout, ClipboardCheck, Images,
} from 'lucide-react'

const ITEM = {
  farmingWorkspace: {
    to: '/farming-workspace', label: '영농업무', icon: Sprout,
    children: [
      { tab: 'intro', label: '영농관리', icon: ClipboardList },
      { tab: 'reports', label: '영농이행 보고서', icon: FileCheck2, permission: 'report:read' },
      { tab: 'gallery', label: '사진 보관함', icon: Images, permission: 'vision:read' },
      { tab: 'issues', label: '현장 확인', icon: ShieldAlert, permission: 'plant:read' },
    ],
  },
  dashboard: { to: '/', label: '현재상태', icon: LayoutDashboard, end: true },
  equipment: { to: '/equipment', label: '설비', icon: Cpu },
  calendar: { to: '/calendar', label: '달력보기', icon: CalendarDays },
  report: { to: '/report', label: '보고서', icon: FileText },
  overview: { to: '/overview', label: '발전소현황', icon: Factory },
  errors: { to: '/errors', label: '에러정보', icon: AlertTriangle },
  comparison: { to: '/comparison', label: '발전소비교', icon: BarChart3 },
  myCompliance: { to: '/my-compliance', label: '영농이행', icon: Sprout },
  planAssessment: { to: '/plan-assessment', label: '계획평가', icon: ClipboardCheck },
  agriDashboard: { to: '/oversight', label: '종합대시보드', icon: ShieldCheck },
  siteDetail: { to: '/site-detail', label: '사업장상세', icon: ClipboardList },
  anomalies: { to: '/anomalies', label: '이상징후', icon: ShieldAlert },
  cctv: { to: '/cctv', label: 'CCTV 트랙터 인식', icon: Video },
  cameraSettings: { to: '/camera-settings', label: '카메라 설정', icon: Video },
  capturePolicies: { to: '/capture-policies', label: '자동 촬영 정책', icon: ClipboardList },
  complianceReport: { to: '/compliance-report', label: '이행리포트', icon: FileCheck2 },
  inspection: { to: '/inspection', label: '현장점검', icon: ClipboardCheck },
  settings: { to: '/settings', label: '설정', icon: Settings },
}

// 역할별 메뉴 — 통합 버전과 같은 구성·순서.
//   admin    시스템 관리자: 발전소 운영 화면 + 감독 화면 전체
//   official 지자체 감독관·점검자: 감독 화면 + 현장점검 + 발전현재(대시보드) + 발전소비교
//   owner    발전사업자(운영자·조회 전용): 발전소 운영 화면 + 영농이행
// CCTV(발전사업자)·설정은 통합 버전에 없는 이 앱의 추가 메뉴.
export const NAV_BY_ROLE = {
  admin: [
    ITEM.agriDashboard, ITEM.dashboard, ITEM.equipment, ITEM.calendar, ITEM.report, ITEM.overview,
    ITEM.errors, ITEM.comparison, ITEM.siteDetail, ITEM.anomalies, ITEM.cctv, ITEM.complianceReport,
    ITEM.planAssessment, ITEM.settings,
  ],
  official: [
    ITEM.agriDashboard, ITEM.siteDetail, ITEM.anomalies, ITEM.cctv, ITEM.complianceReport, ITEM.inspection,
    { ...ITEM.dashboard, label: '발전현재' }, ITEM.comparison, ITEM.planAssessment, ITEM.settings,
  ],
  owner: [
    ITEM.dashboard, ITEM.equipment, ITEM.calendar, ITEM.report, ITEM.overview, ITEM.errors,
    ITEM.comparison, ITEM.myCompliance, ITEM.planAssessment, ITEM.cctv, ITEM.settings,
  ],
}

export function navigationItems(user, menuRole) {
  const ordered = NAV_BY_ROLE[menuRole] || NAV_BY_ROLE.owner
  // Role only orders menus. Permission-bearing screens are available to every
  // account that the server grants access, including operators and viewers.
  const reviewsActivities = hasPermission(user, 'farming_activity:review')
  const stage = reportReviewStage(user)
  const reviewsReports = canOpenReportReview(user)
  const reviewTasks = reviewsActivities || reviewsReports ? [ITEM.agriDashboard, ...(reviewsActivities ? [ITEM.myCompliance] : []), ...(reviewsReports ? [ITEM.complianceReport] : [])] : []
  const cameraTasks = [ITEM.cameraSettings, ITEM.capturePolicies].filter(item => ROUTE_PERMISSIONS[item.to].every(code => hasPermission(user, code)))
  const items = [ITEM.farmingWorkspace, ...reviewTasks, ...cameraTasks, ...ordered, ...Object.values(ITEM).filter((item) => ROUTE_PERMISSIONS[item.to])]
  return items.filter((item, i) => items.findIndex((x) => x.to === item.to) === i)
    .filter((item) => !ROUTE_PERMISSIONS[item.to] || ROUTE_PERMISSIONS[item.to].every((code) => hasPermission(user, code)))
    .map(item => item.to === '/my-compliance' && reviewsActivities ? { ...item, label: '영농활동 검토', search: '?review=1' } : item.to === '/compliance-report' && reviewsReports ? { ...item, label: stage === 'final' ? '보고서 최종 승인' : '보고서 검토·서명', search: '?review=1' } : item)
}
