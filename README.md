# 동양연합 영농형 태양광 — React 대시보드

기존 바닐라 JS 사이트([hmapt01-netizen/dongyang-solar](https://github.com/hmapt01-netizen/dongyang-solar))를
**Vite + React**로 전체 포팅하고, 디자인을 현대적으로 정리한 버전입니다.

## 실행 방법

```bash
npm install
npm run dev      # 개발 서버 (http://localhost:5173)
npm run build    # 프로덕션 빌드 → dist/
npm run preview  # 빌드 결과 미리보기
```

### 전력거래소 SMP·REC 시세 (선택)

대시보드의 SMP·REC 시세는 공공데이터포털 OpenAPI 를 브라우저에서 직접 호출합니다(`src/lib/kpx.js`).
인증키가 없으면 데모 시세로 표시됩니다.

1. [공공데이터포털](https://www.data.go.kr)에서 두 API 활용신청 (같은 인증키 사용)
   - 한국전력거래소_계통한계가격 및 수요예측(하루전 발전계획용) — `B552115/SmpWithForecastDemand`
   - 한국전력거래소_REC 현물시장 정보 — `B552115/RecMarketInfo2`
2. 로컬: 프로젝트 루트 `.env.local` 에 `VITE_DATA_GO_KR_KEY=인증키` (git 에 올라가지 않음) 후 개발 서버 재시작
3. 배포: GitHub 저장소 Settings → Secrets and variables → Actions 에 `DATA_GO_KR_KEY` 등록
   (빌드 결과물에 포함되므로 공개 키로 취급 — 응답은 브라우저에 캐시해 호출 수를 줄임)

## 기술 스택

- **Vite 5** + **React 18** (JSX)
- **react-router-dom** (HashRouter — GitHub Pages 배포 편의)
- **chart.js** + **react-chartjs-2** (원본 차트 설정 재사용)
- **lucide-react** (아이콘 통일 — 원본의 이모지+SVG 혼용 정리)
- 순수 CSS 디자인 시스템 (`src/index.css`) · 라이트/다크 테마

## 폴더 구조

```
src/
├─ data/          plants.js(5개 발전소) · market.js(시세·이력·비교)
├─ lib/           format.js(포맷·CSV) · weather.js(Open-Meteo 실시간 날씨)
├─ context/       AppContext.jsx(발전소 선택·테마·로그인·날씨)
├─ components/
│  ├─ layout/     Layout · TopHeader · Sidebar · navConfig
│  ├─ charts/     시간/월/연 발전량 · REC/SMP 시세 · 상세·MPPT 차트
│  └─ modals/     로그인 · 일간리포트 · 발전소상세 · 인버터/MPPT 로그
└─ views/         Dashboard · Equipment · Calendar · Report ·
                  Overview · Errors · Settings · Comparison
```

## 주요 화면 (원본 8개 뷰 전체 포팅)

| 경로 | 화면 | 내용 |
|------|------|------|
| `/` | 현재상태 | 실시간 KPI·날씨·AI진단·발전/수익 위젯·차트 |
| `/equipment` | 설비 | 인버터/MPPT 실시간 표 + 이력 로그 모달 |
| `/calendar` | 달력보기 | 월별 발전 달력 + 일간 리포트 모달 |
| `/report` | 보고서 | 월간 종합·AI 수익 분석 |
| `/overview` | 발전소현황 | 5개 발전소 종합 카드 + 상세 그래프 모달 |
| `/errors` | 에러정보 | AI 고장 이력(필터) + CSV 내보내기 |
| `/settings` | 설정 | 사용자·계약·알림 설정 |
| `/comparison` | 발전소비교 | 5개 발전소 성과(PR) 비교표 |

## 개선 사항 (옮기면서 개선)

- 세이지/테라코타 팔레트는 유지하되 **간격·타이포·카드 시스템을 정리**
- 아이콘을 **lucide-react 한 세트로 통일** (원본의 이모지+SVG 혼용 제거)
- 인라인 스타일 538개 → **재사용 가능한 CSS 컴포넌트 클래스**로 재구성
- 강제 로그인 오버레이 제거(버튼으로 접근) · 라우팅 기반 SPA
- 라이트/다크 테마 즉시 전환 (localStorage 기억)

## GitHub Pages 배포

`vite.config.js`의 `base`를 레포 이름에 맞게 바꾼 뒤 빌드하세요.

```js
// 예: https://<user>.github.io/dongyang-solar-react/ 로 배포 시
base: '/dongyang-solar-react/',
```

```bash
npm run build   # dist/ 생성 → gh-pages 브랜치 또는 Pages 소스로 배포
```

HashRouter를 사용하므로 새로고침 404 걱정 없이 바로 동작합니다.

## 영농 업무 흐름

상단의 **영농 관리 / 발전소 관리** 버튼으로 업무 영역을 전환합니다. 실계정의 영농업무는 `/#/farming-workspace?tab=start`에서 시작합니다. 상단에서 발전소를 고르고 왼쪽 메뉴에서 업무를 선택합니다.

- 담당자가 **영농업무**를 누르면 예정된 작업이 있을 때 수행 기록으로 이동합니다. 예정된 작업이 없으면 이용 안내가 열립니다.
- **영농계획**에서 가이드로 연간계획을 만들고 작업별 일정과 설명을 수정합니다. 선택한 작업의 **수행 기록 작성**에서 사진과 작업 내용을 제출합니다. **사진 보관함**에서 사진을 먼저 고를 때는 **수행 기록용 사진 선택**을 누릅니다.
- 현장 점검자는 **검수 대시보드**에서 계획, 수행 기록과 사진을 확인하고 활동 전체를 이행 확인하거나 반려합니다. 사진과 AI 분석은 조회용입니다. 평가 대기 목록은 선택한 발전소의 올해 계획 중 서버가 검토 필요로 분류한 미평가 작업을 보여줍니다.
- 계획을 지정한 수행 기록은 확정 시 서버가 해당 계획과 연결합니다. 과거의 미연결 확정 기록은 **영농계획 평가 → 기존 기록 연결**에서 유형과 기간을 확인하고 연결합니다.
- 담당자는 **영농이행 보고서**에서 PDF를 생성합니다. 현장 점검자가 **보고서 검토·서명**에서 1차 검토하고 행정관리자가 **보고서 최종 승인**에서 최종 승인하거나 반려합니다. 서명은 명시적 동의 후 적용하며 원본과 최종 서명 PDF는 별도로 보관합니다.
- 로컬 개발 및 시연 빌드에서는 **설정 → 샘플 시연**에서 기존 로컬 자료로 연습할 수 있습니다. 현장 메모와 연간계획의 인력·장비·재배구역 수정값은 해당 브라우저에서만 유지됩니다.

로컬 개발 서버는 기본적으로 기존 백엔드에 연결합니다. `VITE_API_TARGET`으로 백엔드를 바꾸거나 `VITE_VISION_API_TARGET`으로 별도 비전 서버를 지정할 수 있습니다.

```bash
npm test             # 상태 전이·권한·날짜·연결 재시도 단위 검증
npm run build
npm run test:browser # 이전 주소, 역할별 검토, 계획 연결, 평가와 승인
npm run test:workspace # 영농관리 및 운영 빌드의 샘플 제외
npm run build -- --mode demo
npm run test:workspace -- --demo # 로컬 시연 및 예시 발전 리포트 인쇄
npm run test:camera # 카메라와 사진 보관함
```

브라우저 테스트에서 별도 설치를 사용할 때는 `PLAYWRIGHT_MODULE`, `BROWSER_EXECUTABLE`을 지정합니다. 브라우저 테스트는 업무 API를 테스트 응답으로 격리합니다. 실제 계정에서 저장하면 서버 자료가 변경됩니다.

## 카메라 자동 촬영과 증빙

- **카메라 설정**(`/#/camera-settings`)에서 관리자가 장비를 등록하고 접속 방식과 스트림을 설정합니다.
- **자동 촬영 정책**(`/#/capture-policies`)에서 작업 계획과 카메라를 연결하고 시간대와 이벤트 감지 규칙을 설정합니다.
- **CCTV · AI 분석**(`/#/cctv`)에서 담당자가 영상과 사진을 분석합니다. 검수자는 **사진 검토**에서 저장된 분석 결과와 원본을 비교합니다.

메뉴와 편집 기능은 서버가 반환한 권한에 따릅니다. 새 정책은 비활성으로 시작하며, 실제 카메라 연결 정상 여부를 추정하지 않습니다. 원본 RTSP 주소는 로그·브라우저 저장소에 기록하지 않습니다.

`npm run test:camera`는 빌드된 화면에서 카메라 설정·정책·권한·증빙 검색을 격리된 API 응답으로 검증합니다. 적용 범위와 수동 테스트 순서는 [카메라·Vision 반영 기록](docs/frontend-review/camera-vision-ui-20261125.txt)을 참고하세요. 로컬 개발 화면의 기본 백엔드는 운영 서버이므로 실제 저장은 운영 자료를 변경합니다.
