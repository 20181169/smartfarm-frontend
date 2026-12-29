const { checksum, history, approvalRecord } = require('./report-fixtures.cjs')
const signatures = require('../docs/admin-ui/api-examples.json')
// Run after npm run build. Requires Playwright and a Chromium browser.
// All API responses are fixtures; every non-local/non-fixture request is blocked.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const fs = require('node:fs'), path = require('node:path'), http = require('node:http'), assert = require('node:assert/strict');
const root = process.env.TASK_FRONTEND_DIST || path.resolve(__dirname, '../dist');
const date = '2026-10-22T01:00:00Z';
const plant = {plant_id:'p1', name:'검증 발전소', capacity_kw:100, status:'ACTIVE'};
const basePlan = {plan_id:'plan1',plant_id:'p1',title:'검증 계획',activity_type:'machinery_work',description:'계획 설명',plan_granularity:'period',planned_start_date:'2026-10-01',planned_end_date:'2026-10-31',status:'scheduled'};
const vision = id => ({analysis_id:id,plant_id:'p1',status:'confirmed',model_id:'test-model',analyzed_at:date,captured_at:date,detection_count:1,counts:{tractor:1},detections:[{label:'tractor',confidence:.9}]});
const event = (id,status,analysis) => ({event_id:id,plant_id:'p1',title:id==='returned'?'반려된 경운 작업':id==='draft1'?'검토할 작업':'다른 활동',activity_type:'machinery_work',description:'작업 설명',status,updated_at:date,started_at:date,ended_at:null,evidence_count:1,created_by_user_id:'operator',confirmed_by_user_id:null,confirmed_at:null,evidence:[{analysis_id:analysis,vision_status:'confirmed',evidence_at:date}]});
const readonly = ['plant:read','vision:read','farming_activity:read','farming_plan:read','farming_assessment:read','farming_match:read','report:read','report:download'];
const roles = {
  PLANT_OPERATOR: [...readonly,'farming_activity:create','farming_activity:update','farming_plan:create','farming_plan:update','farming_plan:cancel','report:generate'],
  INSPECTOR: [...readonly,'vision:review','farming_activity:review','farming_assessment:update','farming_match:update','report:review'],
  ADMINISTRATIVE_ADMIN: [...readonly,'report:final_approve'],
  SYS_ADMIN: [...readonly,'vision:review','farming_activity:review','farming_activity:update','farming_activity:create','farming_plan:update','farming_plan:cancel','farming_match:update','farming_assessment:update'],
  VIEWER: readonly,
};
(async () => {
 const server=http.createServer((req,res)=>{
  const file=path.resolve(root,'.'+(new URL(req.url,'http://local').pathname==='/'?'/index.html':new URL(req.url,'http://local').pathname));
  if(!file.startsWith(path.resolve(root)+path.sep)||!fs.existsSync(file)){res.writeHead(404);return res.end()}
  res.setHeader('Content-Type',({'.html':'text/html','.js':'application/javascript','.css':'text/css'})[path.extname(file)]||'application/octet-stream');res.end(fs.readFileSync(file));
 });await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const base=`http://127.0.0.1:${server.address().port}`;
 let browser;
 const launch=()=>chromium.launch({headless:true,...(process.env.BROWSER_EXECUTABLE?{executablePath:process.env.BROWSER_EXECUTABLE}:{})});
 const results=[];
 async function session(role, shared) {
  const context=await browser.newContext({viewport:{width:1440,height:1000}}),p=await context.newPage(),writes=[],errors=[];
  p.setDefaultTimeout(18000);p.on('pageerror',e=>errors.push(e.message));
  await p.addInitScript(()=>localStorage.setItem('dongyang_token','fixture-token'));
  const store=shared||{events:[event('returned','cancelled','own'),event('other','confirmed','used'),event('draft1','draft','review')],reviews:{returned:[{review_id:'old-review',previous_status:'draft',new_status:'cancelled',comment:'제목을 정정해 주세요',reviewed_at:date,reviewer_user_id:'inspector'}],other:[],draft1:[]},plan:{...basePlan},matches:[],approvals:[],reports:[{report_id:'report1',plant_id:'p1',period:'2026-10',file_name:'report.pdf',checksum_sha256:checksum,issued_at:date}]};
  store.signatures ||= {INSPECTOR:signatures.REGISTERED_SIGNATURE_GET.body,ADMINISTRATIVE_ADMIN:signatures.LOCAL_ADMIN_REGISTRATION.body}
  const {events,reviews,plan,matches,approvals,reports}=store;
  const assessments=[];let failure=null, activeRole=role;
  function failOnce(url,status){failure={url,status}}
  await context.route('**/*',async route=>{
   const req=route.request(),url=new URL(req.url());
   if(!url.pathname.startsWith('/api/v1/'))return url.origin===base?route.continue():route.abort();
   const api=url.pathname.slice(7),method=req.method(),json=(data,status=200)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(data)});
   const list=items=>{const skip=Number(url.searchParams.get('skip')||0),limit=Number(url.searchParams.get('limit')||100);return json({items:items.slice(skip,skip+limit),total:items.length,skip,limit})};
   let body;
   if(method!=='GET'){
    body=req.postDataJSON();writes.push({api,method,body});
    if(failure?.url===api){const status=failure.status;failure=null;return json({detail:status===409?'상태가 변경되었습니다. 새로 조회해 주세요.':'작업 권한이 없습니다.'},status)}
    await new Promise(r=>setTimeout(r,120));
   }
   if(api==='/auth/login')return json({access_token:'fixture-token'});
   if(api==='/auth/me')return json({user_id:activeRole,name:'검증 사용자',email:activeRole+'@fixture.local',role_code:activeRole,role_name:activeRole,level:activeRole==='PLANT_OPERATOR'?70:10,permissions:roles[activeRole]});
   if(api==='/plants')return list([plant]);
   if(api==='/farming-activities'&&method==='POST'){
    assert.ok(body.analysis_ids.length);const a={...event('new-event','draft',body.analysis_ids[0]),updated_at:'2026-10-21T02:18:02.123456Z',...body};events.push(a);reviews[a.event_id]=[];return json(a,201);
   }
   if(api==='/farming-activities')return list(events.filter(item=>!url.searchParams.has('status')||item.status===url.searchParams.get('status')));
   const activityMatch=api.match(/^\/farming-activities\/([^/]+)(\/reviews|\/review)?$/);
   if(activityMatch){const [,id,suffix]=activityMatch,a=events.find(e=>e.event_id===id);assert.ok(a,'unknown event');
    if(suffix==='/reviews')return list(reviews[id]);
    if(method==='PATCH'&&suffix==='/review'){if(a.plan_id){assert.equal(body.expected_updated_at,a.updated_at); if(body.status==='confirmed'){a.matched_plan_id=a.plan_id;matches.push({match_id:'m1', plan_id:a.plan_id,event_id:id,event_title:a.title,event_status:'confirmed',event_started_at:date,activity_type:a.activity_type})}}reviews[id].unshift({review_id:'review-'+writes.length,previous_status:a.status,new_status:body.status,comment:body.comment,reviewed_at:date,reviewer_user_id:role});a.status=body.status;a.updated_at='2026-10-21T02:20:00Z';return json(reviews[id][0]);}
    if(method==='PATCH'){assert.equal(a.status,'cancelled');assert.ok(!('plant_id'in body));assert.ok(!('status'in body));Object.assign(a,body,{status:'draft',confirmed_by_user_id:null,confirmed_at:null});return json(a)}
    return json(a);
   }
   if(api==='/vision/analyses')return list(['own','used','free','review','wrong','pending'].map(vision).map(a=>a.analysis_id==='wrong'?{...a,plant_id:'p2'}:a.analysis_id==='pending'?{...a,status:'pending'}:a));
   if(api.endsWith('/image/annotated')||api.endsWith('/image/source'))return route.fulfill({status:404});
   if(api.match(/^\/vision\/analyses\/[^/]+\/reviews$/))return list([{review_id:'vr1',previous_status:'candidate',new_status:'confirmed',comment:'AI 증빙 검토 완료',reviewed_at:date,reviewer_user_id:'inspector'}]);
   if(api.startsWith('/vision/analyses/'))return json(vision(api.split('/')[3]));
   if(api==='/farming-plans/reports/generate'&&method==='POST')return json(reports[0],201);
   if(api==='/farming-plans/reports/archive')return list(reports);
   if(api==='/farming-plans/reports/archive/report1')return json(reports.find(r=>r.report_id==='report1'));
   if(api==='/farming-plans/reports/archive/report1/download')return route.fulfill({status:200,contentType:'application/pdf',body:'%PDF-1.4\n% fixture report\n%%EOF'});
   if(api==='/auth/me/report-signature')return json(store.signatures?.[activeRole] || {})
   if(api==='/farming-plans/reports/archive/report1/approval'){
    if(method==='POST'){
     const stage=role==='INSPECTOR'?'review':'final'
     const r=approvalRecord('report1',stage,body.decision,'실제 검토자',date,body.comment)
     if(body.decision==='approved'){
      const profile=store.signatures[role].data
      const expected={approval_stage:stage,decision:'approved',comment:body.comment,report_checksum_sha256:checksum,signature_confirmed:true}
      if(profile.has_signature){
       assert.deepEqual(body,{...expected,expected_signature_sha256:profile.signature_sha256})
      }else{
       assert.ok(body.signature_data_url.startsWith('data:image/png;base64,'))
       assert.deepEqual(body,{...expected,signature_data_url:body.signature_data_url})
       store.signatures[role]=signatures.FIRST_REGISTRATION.body
      }
      r.signature_sha256=store.signatures[role].data.signature_sha256
     }else{
      assert.deepEqual(body,{approval_stage:stage,decision:'rejected',comment:body.comment,report_checksum_sha256:checksum,signature_confirmed:false})
      assert.ok(body.comment.trim())
     }
     approvals.unshift(r)
     return json(r,201)
    }
    return json(history('report1',approvals))
   }
   if(api==='/farming-plans/reports/assessment-status')return list([
     {...plan,plan_status:'scheduled',phase:'review_required',valid_event_count:0},
     {...plan,plan_id:'excluded',plan_status:'cancelled',phase:'excluded'},
     {...plan,plan_id:'already-done',plan_status:'scheduled',phase:'review_required',final_assessment:'fulfilled'},
   ]);
   if(api==='/farming-plans/reports/data')return json({plant,plant_id:'p1',summary:{},activity_summary:{confirmed_event_count:matches.length,vision_evidence_count:matches.length},plans:matches.length?[{...plan,plan_status:plan.status,phase:'review_required',valid_event_count:matches.length,invalidated_event_count:0,matched_events:matches.map(m=>{const a=events.find(e=>e.event_id===m.event_id);return {...a,event_status:a.status,is_valid_evidence:true,vision_evidence:a.evidence.map(e=>({...e,status:'confirmed',detections:[]}))}})}]:[],total_plans:matches.length?1:0,from_date:url.searchParams.get('from_date'),to_date:url.searchParams.get('to_date'),generated_at:date});
   if(api==='/farming-plans')return list([plan]);
   if(api==='/farming-plans/plan1'&&method==='PATCH'){Object.assign(plan,body);return json(plan)}
   if(api==='/farming-plans/plan1')return json(plan);
   if(api.endsWith('/cancel')){plan.status='cancelled';return json(plan)}
   if(api.endsWith('/match-candidates'))return list(events.filter(e=>e.status==='confirmed'));
   if(api.endsWith('/matches')){if(method==='POST'){events.find(e=>e.event_id===body.event_id).matched_plan_id='plan1';matches.push({match_id:'m1',plan_id:'plan1',event_id:body.event_id,event_title:'다른 활동',event_status:'confirmed',event_started_at:date,activity_type:'machinery_work'});return json(matches[0],201)}return list(matches)}
   if(api.endsWith('/assessment-preview'))return json({phase:'monitoring',valid_event_count:matches.length,invalidated_event_count:0,valid_event_ids:matches.map(m=>m.event_id),final_assessment:assessments[0]?.new_result||null});
   if(api.endsWith('/assessments')){
    if(method==='POST'){const entry={assessment_id:'assessment1',new_result:body.result,comment:body.comment,assessed_at:date};assessments.unshift(entry);return json(entry,201)}
    return list(assessments);
   }
   return list([]);
  });
  async function go(where){await p.goto(base+'/#/'+where);await p.getByRole('button',{name:'로그아웃'}).waitFor()}
  async function close(){assert.deepEqual(errors,[]);await context.close()}
  return {p,writes,go,close,failOnce,store,context,setRole:value=>{activeRole=value}};
 }
 const button=(p,name)=>p.getByRole('button',{name,exact:true});
 const field=(p,name)=>p.getByLabel(name,{exact:true});
 const link=(p,name)=>p.getByRole('link',{name,exact:true});
 const text=(p,name)=>p.getByText(name,{exact:true});
 const cases=[];
 function test(name,run){cases.push({name,run})}
 test('signature dialog and version conflict',async()=>{
   const s=await session('INSPECTOR'), {p}=s
   const {GET_EMPTY_inspector,REGISTERED_SIGNATURE_GET,SIGNATURE_REPLACEMENT,STALE_HASH_CONFLICT}=signatures
   let current=GET_EMPTY_inspector, conflict=false, reads=0
   const puts=[]
   await p.route('**/auth/me/report-signature',async route=>{
    const request=route.request()
    if(request.method()==='GET'){
     reads++
     return route.fulfill({json:current.body})
    }
    const payload=request.postDataJSON()
    puts.push(payload.expected_signature_sha256)
    assert.ok(payload.signature_data_url.startsWith('data:image/png;base64,'))
    if(conflict){
     current=REGISTERED_SIGNATURE_GET
     return route.fulfill({status:409,json:STALE_HASH_CONFLICT.body})
    }
    current=SIGNATURE_REPLACEMENT
    return route.fulfill({json:current.body})
   })
   await s.go('compliance-report?report=report1')
   const open=p.getByRole('button',{name:'보고서 승인',exact:true})
   const dialog=p.getByRole('dialog',{name:'1차 검토 승인 서명'})
   const consent=dialog.getByRole('checkbox')
   const pad=dialog.locator('canvas')
   const edit=dialog.getByRole('button',{name:'다시 서명하기'})
   const save=dialog.getByRole('button',{name:'저장 서명 교체'})
   const draw=async()=>{
    await pad.waitFor()
    const rect=await pad.boundingBox()
    await p.mouse.move(rect.x+20,rect.y+30)
    await p.mouse.down()
    await p.mouse.move(rect.x+120,rect.y+80,{steps:10})
    await p.mouse.up()
   }
   await open.click()
   await pad.waitFor()
   assert.ok(await consent.isDisabled())
   assert.ok(await dialog.getByRole('button',{name:'승인 확정'}).isDisabled())
   await pad.click()
   assert.ok(await consent.isDisabled())
   await draw()
   await consent.check()
   const confirm=dialog.getByRole('button',{name:'승인 확정',exact:true})
   assert.ok(await confirm.isEnabled())
   assert.equal(s.writes.length,0)
   await dialog.getByRole('button',{name:'서명 지우기'}).click()
   assert.ok(await consent.isDisabled())
   assert.equal(await consent.isChecked(),false)
   await p.keyboard.press('Escape')
   await dialog.waitFor({state:'detached'})
   assert.ok(await open.evaluate(button=>document.activeElement===button))
   await p.setViewportSize({width:390,height:844})
   await open.click()
   await pad.waitFor()
   assert.ok(await consent.isDisabled())
   assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1))
   const client=await s.context.newCDPSession(p)
   await client.send('Emulation.setTouchEmulationEnabled',{enabled:true})
   const rect=await pad.boundingBox()
   for(const [type,dx] of [['touchStart',20],['touchMove',100],['touchEnd',0]]){
    await client.send('Input.dispatchTouchEvent',{type,touchPoints:dx?[{x:rect.x+dx,y:rect.y+40}]:[]})
   }
   await consent.check()
   await dialog.getByRole('button',{name:'서명 닫기'}).click()
   await dialog.waitFor({state:'detached'})
   assert.equal(puts.length,0)
   await p.setViewportSize({width:1024,height:768})
   current=REGISTERED_SIGNATURE_GET
   await open.click()
   const image=dialog.getByRole('img',{name:'저장된 서명'})
   await image.waitFor()
   await image.evaluate(el=>el.decode())
   assert.ok(await image.evaluate(el=>el.naturalWidth>0))
   assert.equal(await consent.isChecked(),false)
   await consent.check()
   await edit.click()
   assert.ok(await save.isDisabled())
   await dialog.getByRole('button',{name:'교체 취소'}).click()
   assert.equal(await consent.isChecked(),false)
   await edit.click()
   await draw()
   await save.click()
   await dialog.getByText('서명을 교체했습니다.',{exact:false}).waitFor()
   assert.ok(await image.getAttribute('src')===SIGNATURE_REPLACEMENT.body.data.signature_data_url)
   assert.equal(await consent.isChecked(),false)
   assert.ok(await confirm.isDisabled())
   assert.deepEqual(puts,[REGISTERED_SIGNATURE_GET.body.data.signature_sha256])
   await consent.check()
   await edit.click()
   await draw()
   conflict=true
   await save.click()
   await dialog.getByText('저장된 서명이 변경되었습니다.',{exact:false}).waitFor()
   await image.waitFor()
   assert.ok(await image.getAttribute('src')===REGISTERED_SIGNATURE_GET.body.data.signature_data_url)
   assert.equal(await consent.isChecked(),false)
   assert.deepEqual(puts,[REGISTERED_SIGNATURE_GET.body.data.signature_sha256,SIGNATURE_REPLACEMENT.body.data.signature_sha256])
   assert.ok(await confirm.isDisabled())
   assert.equal(reads,5)
   assert.deepEqual(s.writes,[])
   assert.equal(await p.evaluate(()=>Object.values(localStorage).some(value=>value.includes('data:image/png'))),false)
   await s.close()
 });
 test('approval conflict and 503',async()=>{
   const s=await session('INSPECTOR'),{p}=s
   const approvalPath='/farming-plans/reports/archive/report1/approval'
   s.store.signatures={INSPECTOR:signatures.REGISTERED_SIGNATURE_GET.body}
   let reads=0
   p.on('request',req=>{if(req.method()==='GET' && req.url().endsWith('/report-signature'))reads++})
   await s.go('compliance-report?report=report1')
   const open=p.getByRole('button',{name:'보고서 승인',exact:true})
   const modal=p.getByRole('dialog',{name:'1차 검토 승인 서명'})
   const confirm=modal.getByRole('button',{name:'승인 확정',exact:true})
   const approve=async()=>{
    await open.click()
    await modal.getByRole('img',{name:'저장된 서명'}).waitFor()
    assert.ok(await confirm.isDisabled())
    await modal.getByRole('checkbox').check()
    await confirm.click()
   }
   s.failOnce(approvalPath,409)
   await approve()
   await p.getByText('보고서 상태가 변경되었습니다. 최신 이력을 확인해 주세요.').waitFor()
   await open.waitFor()
   assert.equal(reads,2)
   assert.equal(s.writes.length,1)
   s.failOnce(approvalPath,503)
   await approve()
   await p.getByText('처리 결과를 확인하지 못했습니다.',{exact:false}).waitFor()
   await open.waitFor()
   assert.equal(reads,4)
   assert.equal(s.writes.length,2)
   const record=approvalRecord('report1','review','approved','점검자',date)
   record.signature_sha256=signatures.REGISTERED_SIGNATURE_GET.body.data.signature_sha256
   let sent=0
   await p.route('**/archive/report1/approval',async route=>{
    if(route.request().method()==='GET')return route.fallback()
    sent++
    return route.fulfill({status:201,json:record})
   })
   await approve()
   await p.getByText('승인 이력에서 처리 결과를 확인할 수 없습니다.',{exact:false}).waitFor()
   assert.equal(await open.count(),0)
   assert.equal(sent,1)
   s.store.approvals.unshift(record)
   await p.getByRole('button',{name:'이력 다시 조회'}).click()
   await p.getByRole('group',{name:'보고서 승인 상태'}).getByText('최종 승인 대기').waitFor()
   assert.equal(sent,1)
   await s.close()
 });
 test('lost response and history recovery',async()=>{
   const s=await session('INSPECTOR'),{p}=s
   s.store.signatures={INSPECTOR:signatures.REGISTERED_SIGNATURE_GET.body}
   let attempts=0
   await p.route('**/archive/report1/approval',async route=>{
    if(route.request().method()==='GET')return route.fallback()
    attempts++
    const record=approvalRecord('report1','review','approved','점검자',date)
    record.signature_sha256=signatures.REGISTERED_SIGNATURE_GET.body.data.signature_sha256
    s.store.approvals.unshift(record)
    await route.abort('connectionreset')
   })
   await s.go('compliance-report?report=report1')
   await p.getByRole('button',{name:'보고서 승인',exact:true}).click()
   const modal=p.getByRole('dialog',{name:'1차 검토 승인 서명'})
   await modal.getByRole('checkbox').check()
   await modal.getByRole('button',{name:'승인 확정',exact:true}).click()
   await p.getByRole('group',{name:'보고서 승인 상태'}).getByText('최종 승인 대기').waitFor()
   assert.equal(await p.getByRole('button',{name:'보고서 승인',exact:true}).count(),0)
   assert.equal(attempts,1)
   await s.close()
 });
 test('operator: old creation links, eligible photos, attached plan, atomic review, persisted links and report',async()=>{
   const s=await session('PLANT_OPERATOR'),{p}=s;
   await s.go('my-compliance?create=1');
   await p.waitForURL(/tab=plan$/);
   await s.go('my-compliance?plant=p1&create=1&evidence=free');
   await field(p,'작업 선택').selectOption('plan1');
   await field(p,'수행 증빙 free').waitFor();
   assert.equal(await field(p,'수행 증빙 free').isChecked(),true);
   for(const id of ['used','own','wrong','pending','review'])assert.equal(await field(p,'수행 증빙 '+id).count(),0);
   await field(p,'수행 기록 제목').fill('계획 연결 통합 테스트');
   await button(p,'수행 기록 제출').click();
   await text(p,'계획 연결 통합 테스트').waitFor();
   assert.equal(s.writes.length,1);
   assert.equal(s.writes[0].body.plan_id,'plan1');
   assert.deepEqual(s.writes[0].body.analysis_ids,['free']);
   assert.equal(await field(p,'수행 기록 검토 결과').count(),0);
   const i=await session('INSPECTOR',s.store),q=i.p;
   await i.go('my-compliance?plant=p1&plan=plan1&activity=new-event');
   await field(q,'수행 기록 검토 결과').selectOption('confirmed');
   assert.equal(await field(q,'확정 후 연결할 계획').count(),0);
   await button(q,'수행 기록 검토 저장').click();
   await text(q,'연결된 계획: 검증 계획').waitFor();
   assert.equal(i.writes.length,1);
   assert.equal(i.writes[0].api,'/farming-activities/new-event/review');
   assert.equal(s.store.matches[0].event_id,'new-event');
   await p.reload();
   await link(p,'검증 계획 계획 보기').waitFor();
   assert.equal(await p.getByText(/제출 계획/).count(),0);
   await button(p,'기간 보고서 작성').click();
   await field(p,'시작일').waitFor();
   assert.equal(await field(p,'시작일').inputValue(),'2026-10-01');
   assert.equal(await field(p,'종료일').inputValue(),'2026-10-31');
   await button(p,'운영 PDF 보고서 생성').click();
   await text(p,'새로 생성한 보고서입니다.').waitFor();
   assert.equal(s.writes.at(-1).api,'/farming-plans/reports/generate');
   await i.go('compliance-report?plant=p1&report=report1');
   await button(q,'보고서 승인').click();await q.locator('dialog input[type=checkbox]').check()
   await button(q,'승인 확정').click()
   await q.getByRole('group',{name:'보고서 승인 상태'}).getByText('최종 승인 대기').waitFor()
   assert.equal(await button(q,'최종 서명 PDF 다운로드').count(),0)
   const admin=await session('ADMINISTRATIVE_ADMIN',s.store)
   await admin.go('compliance-report?plant=p1&report=report1')
   await button(admin.p,'최종 승인').click()
   await admin.p.locator('dialog input[type=checkbox]').check()
   await button(admin.p,'최종 승인 확정').click()
   await button(admin.p,'최종 서명 PDF 다운로드').waitFor()
   await admin.close()
   assert.equal(s.store.approvals.length,2);
   await p.reload();
   await button(p,'최종 서명 PDF 다운로드').waitFor();
   const download=p.waitForEvent('download');await button(p,'PDF 다운로드').click();
   assert.equal((await download).suggestedFilename(),'영농이행 점검 보고서_2026-10.pdf');
   assert.equal(await button(p,'보고서 승인').count(),0);
   await i.close();await s.close();
 });
 test('legacy returns: 409 retry updates same event and keeps review history',async()=>{
   const s=await session('PLANT_OPERATOR'),{p}=s;
   await s.go('my-compliance?activity=returned');
   await text(p,'제목을 정정해 주세요').waitFor();
   await field(p,'보완할 작업 계획').selectOption('plan1');
   await button(p,'수행 기록 보완·재제출').click();
   await field(p,'수행 증빙 own').waitFor();
   assert.equal(await field(p,'수행 증빙 own').isChecked(),true);
   await field(p,'수행 기록 제목').fill('정정한 경운 작업');
   s.failOnce('/farming-activities/returned',409);
   await button(p,'보완 후 다시 제출').click();
   await p.getByText(/상태가 변경되었습니다/).waitFor();
   await button(p,'보완 후 다시 제출').click();
   await text(p,'정정한 경운 작업').waitFor();
   const last=s.writes.at(-1);assert.equal(last.method,'PATCH');assert.equal(last.api,'/farming-activities/returned');
   assert.deepEqual(Object.keys(last.body).sort(),['activity_type','analysis_ids','description','title']);
   const history=p.getByRole('region',{name:'검토 이력',exact:true});
   await text(history,'제목을 정정해 주세요').waitFor();
   assert.doesNotMatch(await history.innerText(),/검토자 ID|inspector/i);
   assert.equal(await button(p,'수행 기록 보완·재제출').count(),0);
   await s.close();
 });
 test('reviewer: pending counts, 403 retry, required reasons, photo history, approval signature',async()=>{
   const s=await session('INSPECTOR'),{p}=s;
   await s.go('farming-workspace?tab=intro');
   const tasks=p.getByRole('region',{name:'현장관리자 검토 업무',exact:true});
   await tasks.getByRole('link',{name:/^수행 기록 검토/}).click();
   await p.getByRole('group',{name:'수행 기록 상태',exact:true}).getByRole('button',{name:/검토 대기/,pressed:true}).waitFor();
   const side=p.locator('#farming-menu');
   assert.deepEqual(await side.locator('a > span:first-of-type').allTextContents(),['수행 기록 검토','사진 보관함','영농계획 평가','보고서 검토·서명']);
   await side.locator('.nav-count').nth(1).waitFor();
   assert.deepEqual(await side.locator('.nav-count').allTextContents(),['1','1']);
   await button(p,'수행 기록 상세·검토').click();
   await field(p,'수행 기록 검토 결과').selectOption('cancelled');
   const save=button(p,'수행 기록 검토 저장');
   assert.ok(await save.isDisabled());
   await field(p,'수행 기록 검토 의견').fill('사진을 보완해 주세요');
   s.failOnce('/farming-activities/draft1/review',403);await save.click();
   await p.getByText(/권한이 없습니다/).waitFor();
   await save.click();await text(p,'사진을 보완해 주세요').waitFor();
   await side.locator('a[aria-description="검토 대기 0건"]').filter({hasText:'수행 기록 검토'}).waitFor();
   assert.equal(await button(p,'수행 기록 보완·재제출').count(),0);
   await s.go('cctv?plant=p1&evidence=review');
   await text(p,'AI 증빙 검토 완료').waitFor();assert.equal(await button(p,'사진 검토 저장').count(),0);await button(p,'원본 사진').click();
   await link(side,'보고서 검토·서명').click();await p.getByRole('region',{name:'운영 보고서 보관함'}).waitFor();
   await s.go('compliance-report?report=report1');
   await button(p,'보고서 반려').click();assert.ok(await button(p,'반려 확정').isDisabled());
   await field(p,'보고서 검토 의견').fill('누락 자료 확인');
   await Promise.all([
     p.waitForResponse(r=>r.url().endsWith('/report1/approval') && r.request().method()==='POST' && r.status()===201),
     button(p,'반려 확정').click(),
   ]);
   await p.getByText('1차 검토 · 반려 · 실제 검토자 / 점검자').waitFor();
   assert.equal(await button(p,'보고서 승인').count(),0)
   assert.equal(s.store.approvals.length,1)
   await s.close();
 });
 test('admin: edit and cancel, legacy linking, assessment history, linked record integrity',async()=>{
   const s=await session('SYS_ADMIN'),{p}=s;
   await s.go('oversight');
   await p.getByRole('region',{name:'처리 대기 업무',exact:true}).waitFor();
   const queue=p.getByRole('region',{name:'평가 대기 계획'});
   await queue.getByRole('link').first().waitFor();
   assert.equal(await queue.getByRole('link').count(),1);
   await queue.getByRole('link').click();
   await field(p,'평가할 작업 계획').waitFor();
   assert.equal(await field(p,'평가할 작업 계획').inputValue(),'plan1');
   await button(p,'기존 기록 연결').click();
   await field(p,'연결할 수행 기록').selectOption('other');
   await field(p,'연결 의견').fill('증빙 확인');await button(p,'수행 기록 연결').click();
   await text(p,'유효 증빙').waitFor();
   assert.equal(s.writes[0].body.event_id,'other');
   await link(p,'기록·증빙 확인').click();await text(p,'다른 활동').waitFor();
   await button(p,'평가로 돌아가기').click();
   await field(p,'평가 결과').selectOption('fulfilled');
   await field(p,'평가 의견').fill('증빙 대조 완료');
   await button(p,'평가 저장').click();await text(p,'증빙 대조 완료').waitFor();
   assert.equal(s.writes.length,2);
   await button(p,'계획 상세').click();
   await button(p,'선택한 작업 수정').click();
   await field(p,'작업 유형').selectOption('harvesting');
   await button(p,'작업 계획 저장').click();
   await p.getByText(/연결된 활동과 맞지 않는 수정/).waitFor();
   assert.equal(s.writes.length,2);
   await field(p,'작업 유형').selectOption('machinery_work');
   await field(p,'작업 계획명').fill('수정된 작업');
   await button(p,'작업 계획 저장').click();
   await p.locator('.fw-task-toggle').filter({hasText:'수정된 작업'}).waitFor();
   await button(p,'계획 취소').click();
   assert.equal(s.writes.length,3);
   await field(p,'취소 사유').fill('일정 변경');
   await button(p,'계획 취소 확정').click();
   await p.locator('.fw-task-toggle').filter({hasText:'취소됨'}).waitFor();
   assert.equal(s.writes.length,4);assert.equal(s.writes.at(-1).body.comment,'일정 변경');
   assert.equal(await button(p,'선택한 작업 수정').count(),0);
   await s.go('farming-workspace?tab=records&view=assess&plan=plan1');
   await text(p,'이 계획은 평가 대상에서 제외되었습니다.').waitFor();
   assert.equal(await button(p,'기존 기록 연결').count(),0);
   await s.close();
 });
 test('viewer: read-only records, plan assessment, report period and plant guard',async()=>{
   const s=await session('VIEWER'),{p}=s;
   await s.go('my-compliance?activity=draft1');await p.getByRole('heading',{name:'검토할 작업',exact:true}).waitFor();
   assert.equal(await field(p,'수행 기록 검토 결과').count(),0);
   await s.go('plan-assessment');await text(p,'연결된 수행 기록이 없습니다.').waitFor();
   assert.equal(await field(p,'평가 결과').count(),0);
   assert.equal(await button(p,'기존 기록 연결').count(),0);
   await s.go('compliance-report?plant=p1&from=2026-10-05&to=2026-10-23');
   await field(p,'시작일').waitFor();
   assert.equal(await field(p,'시작일').inputValue(),'2026-10-05');
   assert.equal(await field(p,'종료일').inputValue(),'2026-10-23');
   assert.equal(await button(p,'운영 PDF 보고서 생성').count(),0);
   await s.go('compliance-report?review=1');
   await p.getByRole('region',{name:'운영 보고서 보관함'}).waitFor();
   assert.equal(await button(p,'보고서 승인').count(),0);
   await s.go('my-compliance?plant=p2&activity=draft1');
   await text(p,'이 링크의 발전소에 접근할 수 없습니다.').waitFor();
   assert.equal(await text(p,'검토할 작업').count(),0);
   await button(p,'현재 발전소로 이동').click();await p.waitForURL(/tab=records$/);
   assert.deepEqual(s.writes,[]);await s.close();
 });
 test('future: mismatched photos cannot be attached and assessment waits until the next day',async()=>{
   const s=await session('PLANT_OPERATOR'),{p}=s;
   s.store.plan.planned_start_date='2999-11-02';s.store.plan.planned_end_date='2999-11-02';
   await s.go('my-compliance?create=1&plan=plan1&evidence=free');
   await p.getByRole('alert').filter({hasText:'계획 기간 밖'}).waitFor();
   assert.ok(await button(p,'수행 기록 제출').isDisabled());assert.deepEqual(s.writes,[]);
   const i=await session('INSPECTOR',s.store);
   await i.go('plan-assessment?plant=p1&plan=plan1');
   await field(i.p,'평가할 작업 계획').waitFor();assert.equal(await field(i.p,'평가 결과').count(),0);
   assert.deepEqual(i.writes,[]);await i.close();await s.close();
 });
 test('cross-tab: identity transition resets permissions, menu and queue',async()=>{
   const s=await session('PLANT_OPERATOR'),{p}=s;
   await s.go('my-compliance');await button(p,'수행 기록 작성').waitFor();
   const second=await s.context.newPage();await second.goto(base+'/');
   s.setRole('INSPECTOR');await second.evaluate(()=>localStorage.setItem('dongyang_token','inspector-fixture-token'));
   await p.getByPlaceholder('이메일 입력').waitFor();
   await p.locator('#primary-sidebar').waitFor({state:'detached'});
   assert.equal(await link(p,'사진 보관함').count(),0);
   assert.equal(await button(p,'수행 기록 작성').count(),0);
   assert.deepEqual(s.writes,[]);await s.close();
 });
 try {
   const failures=[];
   for(const {name,run} of cases){
     browser=await launch();
     try {await run();results.push(name)}
     catch(e){failures.push(name);console.error(name,e.message.slice(0,450),e.stack?.split('\n').find(line=>line.includes('workflow.browser.cjs')))}
     await browser.close();
   }
   console.log(JSON.stringify({passed:results,failed:failures,externalBusinessWrites:0},null,2));
   if(failures.length)process.exitCode=1;
 } finally {await browser?.close();await new Promise(r=>server.close(r))}
})().catch(e=>{console.error(e);process.exitCode=1});
