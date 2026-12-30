import fieldPhoto from '../assets/preview-field.webp'
import { workflowDate } from './workflow.js'

const plants = [
  { plant_id: 'preview-1', name: '햇살 영농형 발전소', address: '전라남도 나주시', capacity_kw: 150 },
  { plant_id: 'preview-2', name: '푸른들 발전소', address: '전라남도 영암군', capacity_kw: 100 },
  { plant_id: 'preview-3', name: '솔바람 발전소', address: '전라남도 해남군', capacity_kw: 200 },
].map(plant => ({ ...plant, status: 'ACTIVE', owner_name: '한빛농장', safety_manager_name: '김하늘', contractor_name: '그린에너지' }))

const page = items => ({ items, total: items.length, count: items.length })
const archive = '/farming-plans/reports/archive'

function makeRecords(plant, index) {
  const { plant_id, capacity_kw } = plant
  const year = Number(workflowDate().slice(0, 4))
  const submission_id = plant_id + '-annual'
  const tasks = [
    { title: '밭 정리 및 경운', activity_type: 'machinery_work', description: '트랙터로 밭을 갈고 이랑을 정리했습니다.' },
    { title: '관수 시설 점검', activity_type: 'irrigation', description: '배수로를 정리하고 관수 상태를 점검했습니다.' },
  ]
  const plans = tasks.map((task, i) => ({
    ...task, plant_id, submission_id, plan_id: plant_id + '-plan-' + i, status: 'scheduled',
    plan_granularity: 'period', planned_start_date: year + '-01-01', planned_end_date: year + '-12-31',
  }))
  const submission = { plant_id, submission_id, plan_year: year, crop_name: '상추', plans }
  const guide = {
    guide_id: 'preview-guide', crop_name: submission.crop_name, status: 'active', current_version_number: 1,
    current_version: { guide_version_id: 'preview-version', version_number: 1, tasks: tasks.map((task, i) => ({
      ...task, task_id: 'task-' + i, display_order: i + 1, start_month: 1, end_month: 12,
    })) },
  }
  const time = new Date().toISOString()
  const photo = {
    plant_id, analysis_id: plant_id + '-photo', status: 'candidate', source_type: 'upload',
    captured_at: time, analyzed_at: time, detection_count: 1, counts: { tractor: 1 },
    detections: [{ detection_id: 'tractor-1', label: 'tractor', confidence: 0.96 }],
  }
  const activities = plans.map((plan, i) => ({
    ...plan, event_id: plant_id + '-activity-' + i, started_at: time, updated_at: time,
    status: i === 0 || index !== 1 ? 'confirmed' : 'draft', matched_plan_id: i === 0 ? plan.plan_id : null,
    evidence_count: i === 0 ? 1 : 0,
    evidence: i === 0 ? [{ analysis_id: photo.analysis_id, vision_status: photo.status, evidence_at: time }] : [],
  }))
  const report_id = plant_id + '-report'
  const report = {
    report_id, plant_id, period: workflowDate().slice(0, 7), issued_at: time,
    checksum_sha256: String(index + 1).repeat(64), file_name: '영농이행보고서.pdf',
  }
  const review = index === 2 ? null : {
    report_id, approval_id: report_id + '-review', approval_stage: 'review', decision: 'approved',
    reviewer_user_id: 'preview-inspector', reviewer_name: '이정원', reviewer_role_code: 'INSPECTOR',
    reviewer_role_name: '현장점검자', created_at: time, signed_at: time, has_signature: true,
    signature_sha256: 'b'.repeat(64), report_checksum_sha256: report.checksum_sha256,
    comment: '영농계획과 수행 기록 및 증빙 자료를 확인했습니다.',
  }
  const history = {
    report_id, workflow_status: review ? 'pending_final_approval' : 'pending_review',
    review, final: null, latest: review, ...page(review ? [review] : []),
  }
  const device_id = plant_id + '-inverter'
  const inverter = {
    plant_id, device_id, device_type: 'inverter', model: 'PV-' + capacity_kw,
    name: '인버터 1', status: 'ACTIVE',
  }
  const power = capacity_kw * 0.72
  const readings = Array.from({ length: 13 }, (_, i) => ({
    device_id, measured_at: new Date(Date.now() - i * 300000).toISOString(),
    grid_power_kw: +(power * (1 - i * 0.02)).toFixed(1), grid_frequency_hz: 60,
    pv_power_kw: power * 1.04, pv_total_voltage_v: 620, pv_total_current_a: power * 1.04 / 0.62,
    grid_rs_voltage_v: 380, grid_st_voltage_v: 381, grid_tr_voltage_v: 379,
    corrected_energy_wh: 124500000 - i * 6000,
  }))
  const sensors = [
    { temperature_c: 24, humidity_pct: 54, wind_speed_ms: 2.3 },
    { temperature_type: 'surface', temperature_c: 36, irradiance_type: 'inclined', irradiance_wm2: 780 },
    { irradiance_type: 'horizontal', irradiance_wm2: 710 },
  ].map(sensor => ({ ...sensor, measured_at: time }))
  return { plant, plans, submission, guide, activities, photo, report, history, inverter, readings, sensors }
}

export function createPreview(roleCode) {
  const admin = roleCode === 'ADMINISTRATIVE_ADMIN'
  if (!admin && roleCode !== 'PLANT_OPERATOR') throw new Error('지원하지 않는 샘플입니다.')
  const scope = admin ? plants : plants.slice(0, 1)
  const profile = {
    source: 'preview', userId: 'preview-' + roleCode, name: '샘플', roleCode, permissionsLoaded: true,
    roleName: admin ? '행정관리자' : '발전소 담당자',
    permissions: [
      'plant:read', 'dashboard:read', 'telemetry:read', 'device:read', 'farming_plan:read',
      'farming_activity:read', 'farming_match:read', 'farming_assessment:read', 'vision:read', 'report:read',
      ...(admin ? ['report:final_approve'] : []),
    ],
  }
  const records = scope.map(makeRecords)
  const guide = records[0].guide
  const responses = new Map([
    ['/plants', page(scope)], ['/crop-guides', page([guide])],
    ['/crop-guides/' + guide.guide_id, guide],
    ['/crop-guides/' + guide.guide_id + '/versions', page([guide.current_version])],
  ])
  for (const data of records) {
    const { plant, report, history, plans, activities, photo } = data
    responses.set('/dashboard/plants/' + plant.plant_id + '/overview', {
      plant, devices: { inverters: 1, cameras: 0 }, collector_health: { overall_status: plant.plant_id === 'preview-3' ? 'DOWN' : 'HEALTHY' },
      data_status: { last_updated_at: data.readings[0].measured_at },
    })
    responses.set(archive + '/' + report.report_id, report)
    responses.set(archive + '/' + report.report_id + '/approval', history)
    for (const activity of activities) {
      responses.set('/farming-activities/' + activity.event_id, activity)
      responses.set('/farming-activities/' + activity.event_id + '/reviews', page([]))
    }
    for (const plan of plans) {
      const event = activities.find(activity => activity.matched_plan_id === plan.plan_id)
      const match = event && {
        match_id: 'match-' + event.event_id, plan_id: plan.plan_id, event_id: event.event_id,
        event_title: event.title, event_status: event.status, event_started_at: event.started_at,
        activity_type: event.activity_type,
      }
      responses.set('/farming-plans/' + plan.plan_id + '/assessment-preview', {
        phase: 'monitoring', valid_event_count: event ? 1 : 0, invalidated_event_count: 0,
        valid_event_ids: event ? [event.event_id] : [], final_assessment: null,
      })
      responses.set('/farming-plans/' + plan.plan_id, plan)
      responses.set('/farming-plans/' + plan.plan_id + '/matches', page(match ? [match] : []))
      responses.set('/farming-plans/' + plan.plan_id + '/assessments', page([]))
    }
    responses.set('/vision/analyses/' + photo.analysis_id, photo)
    responses.set('/vision/analyses/' + photo.analysis_id + '/reviews', page([]))
  }

  async function read(path) {
    const { pathname, searchParams: params } = new URL(path, 'https://preview.invalid')
    if (records.some(({ photo }) => pathname === '/vision/analyses/' + photo.analysis_id + '/image/source')) {
      return (await fetch(fieldPhoto)).blob()
    }
    if (responses.has(pathname)) return structuredClone(responses.get(pathname))
    const data = records.find(item => item.plant.plant_id === params.get('plant_id'))
    if (data) {
      const { plant, plans, activities, photo, readings } = data
      switch (pathname) {
        case '/devices': return page([data.inverter])
        case '/telemetry/inverter/latest': return page(readings.slice(0, 1))
        case '/telemetry/inverter/history': return page(readings)
        case '/telemetry/environment/latest': return page(data.sensors)
        case '/alerts/active':
        case '/alerts/recent': return page([])
        case '/farming-plan-submissions': return page([data.submission])
        case '/farming-plans': return page(plans)
        case '/farming-activities': return page(activities.filter(activity =>
          ['status', 'plan_id'].every(key => !params.has(key) || params.get(key) === activity[key])))
        case '/vision/analyses': return page([photo])
        case archive: return page([data.report])
        case '/farming-plans/reports/data': {
          const events = activities.filter(event => event.status === 'confirmed' &&
            workflowDate(event.started_at) >= params.get('from_date') && workflowDate(event.started_at) <= params.get('to_date'))
          const rows = plans.filter(plan => !params.has('plan_id') || params.get('plan_id') === plan.plan_id)
          return {
            plant_id: plant.plant_id, total_plans: rows.length, activity_summary: { confirmed_event_count: events.length },
            plans: rows.map(plan => ({ ...plan, matched_events: events.filter(event => event.plan_id === plan.plan_id) })),
          }
        }
        case '/farming-plans/reports/assessment-status':
          return page(plans.map(plan => ({ ...plan, plan_status: plan.status, phase: 'monitoring' })))
        case '/farming-plans/reports/assessment-summary':
          return { plant_id: plant.plant_id, total_plans: plans.length, assessment_counts: { fulfilled: 1, not_fulfilled: 0, unable_to_determine: 0, unassessed_review_required: 0 } }
      }
    }
    throw new Error('샘플 화면에서 제공하지 않는 자료입니다.')
  }
  return { profile, read }
}
