import { demoEnabled } from '../../lib/demoMode'
const steps = [
  {
    tab: 'plan', title: '작업할 기간 정하기', link: '영농계획 열기',
    live: '‘재배 가이드’에서 재배 연도를 고르고 ‘이 가이드로 영농계획 작성’을 누르세요. 권장 일정과 작업 설명이 채워진 계획이 생성됩니다. ‘내 영농계획’에서 작업별 날짜와 설명을 수정하고, 인력·장비·재배구역은 ‘계획 정보 수정’에서 이 브라우저에 저장하세요.',
    sample: demoEnabled ? '시연 역할을 ‘발전소 담당자 화면’으로 두고 재배계획을 저장하세요. 기존 계획이 있으면 이번에 연습할 작업 단계를 확인하세요.' : '',
  },
  {
    tab: 'gallery', title: '작업을 증명할 사진 준비하기', link: '사진 갤러리 열기',
    sample: demoEnabled ? '사진 갤러리에서 작업 단계를 고르고 샘플 사진을 선택하세요. 선택한 사진은 다음 단계의 수행 기록에 첨부됩니다.' : '',
  },
  {
    tab: 'records', title: '수행한 작업을 제출하고 검토하기', link: '수행 기록 열기',
    live: '영농계획에서 작업을 열고 ‘수행 기록 작성’을 누르세요. 작업일을 정하고 후보 또는 확정 사진을 고른 뒤 수행 내용을 입력합니다. ‘원본 보기’를 누르면 사진 보관함에서 원본을 확인한 뒤 작성 중인 기록으로 돌아올 수 있습니다. 검수자는 수행 내용과 첨부 사진을 함께 확인해 제출 계획에 자동 연결되도록 승인하거나 반려 사유를 남깁니다.',
    sample: demoEnabled ? '작업일·제목·내용을 입력하고 증빙 사진을 한 장 이상 첨부하세요. 작업 전과 후를 보여 주는 서로 다른 논 전경 사진도 골라 기록을 저장합니다.' : '',
  },
  {
    tab: 'reports', title: '기간별 보고서 확인하기', link: '보고서 열기',
    live: '검수자는 ‘영농계획 평가’에서 작업별 이행 여부를 평가합니다. 담당자는 작업일이 포함된 기간을 조회하고 PDF 보고서를 생성합니다. 검수자는 보관함에서 해당 파일을 열어 승인하거나 반려합니다. 승인 후에는 승인 기록이 포함된 PDF도 내려받을 수 있습니다.',
    sample: demoEnabled ? '담당자 화면에서 보고서 기간을 정해 초안을 만들고 검토를 요청하세요. 화면 위의 시연 역할을 검토자로 바꾸면 같은 보고서를 열어 승인하거나 반려할 수 있습니다.' : '',
  },
]

export default function WorkspaceIntro({ sample = false, go, canOpen }) {
  return <section className="fw-panel fw-intro" aria-label="영농관리 이용 안내">
    <h2>영농관리 이용 안내</h2>
    <p>이곳은 영농형 태양광 발전소에서 어떤 농작업을 계획했고 실제로 무엇을 했는지 기록하는 공간입니다. 작업 계획 하나를 정한 뒤 증빙과 수행 기록을 연결하면, 원하는 기간의 영농이행 보고서를 만들 수 있습니다.</p>
    <p className="fw-intro-mode">{demoEnabled && sample
      ? '샘플 시연에서는 한 브라우저에서 담당자와 검토자 역할을 바꿔 가며 연습할 수 있습니다. 연습한 내용은 이 브라우저에 저장됩니다.'
      : '운영 자료에서는 담당자가 계획과 수행 기록을 작성하고 검수자가 제출 내용을 확인합니다. 화면에 표시되는 작업 버튼은 로그인한 계정의 권한에 따라 달라집니다.'}</p>
    <h3>처음부터 보고서까지</h3>
    <ol>{steps.filter(step => sample || step.live).map(step => <li key={step.tab}><h4>{step.title}</h4>
      <p>{sample ? step.sample : step.live}</p>
      {canOpen(step.tab) && <button type="button" className="fw-intro-link" onClick={() => go(step.tab)}>{step.link}</button>}
    </li>)}</ol>
    {!sample && canOpen('gallery') && <>
      <h3>사진 보관함</h3>
      <p>작업 사진을 업로드하거나 카메라 촬영 결과와 원본을 확인할 때 엽니다. 후보·확정 사진은 수행 기록에서 작업일별로 선택할 수 있습니다.</p>
      <button type="button" className="fw-intro-link" onClick={() => go('gallery')}>사진 보관함 열기</button>
    </>}
    <h3>{sample ? '현장 확인이 필요할 때' : '현장 특이 사항을 남길 때'}</h3>
    <p>{sample ? '‘현장 확인’에서는 검토자가 점검을 요청하고 담당자가 조치 내용을 남기는 과정을 연습할 수 있습니다.'
      : '현장 메모는 현재 계정과 발전소별로 이 브라우저에만 저장됩니다.'}</p>
    {canOpen('issues') && <button type="button" className="fw-intro-link" onClick={() => go('issues')}>{sample ? '현장 확인 열기' : '현장 메모 열기'}</button>}
  </section>
}
