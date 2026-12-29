import { CheckCircle2, CircleAlert, Clock3, XCircle } from 'lucide-react'
import './ReportDecision.css'

const decisions = {
  pending_review: ['검토 대기', Clock3],
  pending_final_approval: ['최종 승인 대기', Clock3],
  review_rejected: ['1차 검토 반려', XCircle],
  final_rejected: ['최종 승인 반려', XCircle],
  approved: ['승인 완료', CheckCircle2],
  rejected: ['반려', XCircle],
  unknown: ['확인 필요', CircleAlert],
}

export default function ReportDecision({ status }) {
  const [label, Icon] = decisions[status] || decisions.unknown
  return <span className="fw-report-decision" data-decision={status?.endsWith('_rejected') ? 'rejected' : status} role="group" aria-label="보고서 승인 상태">
    <Icon size={17} aria-hidden="true" />{label}
  </span>
}
