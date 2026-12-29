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
const event = (id,status,analysis) => ({event_id:id,plant_id:'p1',title:id==='returned'?'반려된 경운 작업':id==='draft1'?'검토할 작업':'다른 활동',activity_type:'machinery_work',description:'작업 설명',status,started_at:date,updated_at:date,ended_at:null,evidence_count:1,created_by_user_id:'operator',confirmed_by_user_id:null,confirmed_at:null,evidence:[{analysis_id:analysis,vision_status:'confirmed',evidence_at:date}]});
const readonly = ['plant:read','vision:read','farming_activity:read','farming_plan:read','farming_assessment:read','farming_match:read','report:read','report:download'];
const roles = {
  PLANT_OPERATOR: [...readonly,'farming_activity:create','farming_activity:update','farming_plan:create','farming_plan:update','farming_plan:cancel','report:generate'],
  INSPECTOR: [...readonly,'vision:review','farming_activity:review','farming_assessment:update','farming_match:update','report:review'],
  SYS_ADMIN: [...readonly,'vision:review','farming_activity:review','farming_activity:update','farming_activity:create','farming_plan:update','farming_plan:cancel','farming_match:update','farming_assessment:update','report:review'],
  ADMINISTRATIVE_ADMIN: [...readonly,'report:final_approve'],
  VIEWER: readonly,
};
(async () => {
 const server=http.createServer((req,res)=>{
  const file=path.resolve(root,'.'+(new URL(req.url,'http://local').pathname==='/'?'/index.html':new URL(req.url,'http://local').pathname));
  if(!file.startsWith(path.resolve(root)+path.sep)||!fs.existsSync(file)){res.writeHead(404);return res.end()}
  res.setHeader('Content-Type',({'.html':'text/html','.js':'application/javascript','.css':'text/css'})[path.extname(file)]||'application/octet-stream');res.end(fs.readFileSync(file));
 });await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const base=`http://127.0.0.1:${server.address().port}`;
 const browser=await chromium.launch({headless:true,...(process.env.BROWSER_EXECUTABLE?{executablePath:process.env.BROWSER_EXECUTABLE}:{})});
 const results=[];
 async function session(role, shared) {
  const context=await browser.newContext({viewport:{width:1440,height:1000}}),p=await context.newPage(),writes=[],errors=[];
  p.setDefaultTimeout(12000);p.on('pageerror',e=>errors.push(e.message));
  await p.addInitScript(()=>localStorage.setItem('dongyang_token','fixture-token'));
  const store=shared||{events:[event('returned','cancelled','own'),event('other','confirmed','used'),event('draft1','draft','review')],reviews:{returned:[{review_id:'old-review',previous_status:'draft',new_status:'cancelled',comment:'제목을 정정해 주세요',reviewed_at:date,reviewer_user_id:'inspector'}],other:[],draft1:[]},plan:{...basePlan},matches:[],approvals:[],reports:[{report_id:'report1',plant_id:'p1',period:'2026-10',file_name:'report.pdf',issued_at:date,checksum_sha256:checksum}]};
  const {events,reviews,plan,matches,approvals,reports}=store;
  let failure=null, activeRole=role;
  function failOnce(url,status){failure={url,status}}
  await context.route('**/*',async route=>{
   const req=route.request(),url=new URL(req.url());
   if(!url.pathname.startsWith('/api/v1/'))return url.origin===base?route.continue():route.abort();
   const api=url.pathname.slice(7),method=req.method(),json=(data,status=200)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(data)});
   const list=items=>{const skip=Number(url.searchParams.get('skip')||0),limit=Number(url.searchParams.get('limit')||100);return json({items:items.slice(skip,skip+limit),total:items.length,skip,limit})};
   let body;
   if(method!=='GET'){
    body=req.postDataJSON();writes.push({api,method,body});
    if(failure?.url===api){const status=failure.status;failure=null;if(status===422)return json({detail:[{loc:['body','comment'],msg:'검토 의견을 확인해 주세요.'}]},status);return json({detail:status===409?'상태가 변경되었습니다. 새로 조회해 주세요.':'작업 권한이 없습니다.'},status)}
    await new Promise(r=>setTimeout(r,120));
   }
   if(api==='/auth/login' && method==='POST'){
    assert.equal(body.email, activeRole+'@fixture.local');
    return json({access_token:activeRole+'-fixture-token'});
   }
   if(api==='/auth/me')return json({user_id:activeRole,name:'검증 사용자',email:activeRole+'@fixture.local',role_code:activeRole,role_name:activeRole,level:activeRole==='PLANT_OPERATOR'?70:10,permissions:roles[activeRole]});
   if(api==='/plants')return list([plant]);
   if(api==='/farming-activities'&&method==='POST'){
    assert.ok(body.analysis_ids.length);const a={...event('new-event','draft',body.analysis_ids[0]),updated_at:'2026-10-21T02:18:02.123456Z',...body};events.push(a);reviews[a.event_id]=[];return json(a,201);
   }
   if(api==='/farming-activities')return list(events);
   const activityMatch=api.match(/^\/farming-activities\/([^/]+)(\/reviews|\/review)?$/);
   if(activityMatch){const [,id,suffix]=activityMatch,a=events.find(e=>e.event_id===id);assert.ok(a,'unknown event');
    if(suffix==='/reviews')return list(reviews[id]);
    if(method==='PATCH'&&suffix==='/review'){assert.equal(body.expected_updated_at,a.updated_at); if(a.plan_id){ if(body.status==='confirmed'){a.matched_plan_id=a.plan_id;matches.push({match_id:'m1', plan_id:a.plan_id,event_id:id,event_title:a.title,event_status:'confirmed',event_started_at:date,activity_type:a.activity_type})}}reviews[id].unshift({review_id:'review-'+writes.length,previous_status:a.status,new_status:body.status,comment:body.comment,reviewed_at:date,reviewer_user_id:role});a.status=body.status;return json(reviews[id][0]);}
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
   if(api==='/farming-plans/reports/data')return json({plant,plant_id:'p1',summary:{},activity_summary:{confirmed_event_count:matches.length,vision_evidence_count:matches.length},plans:matches.length?[{...plan,plan_status:plan.status,phase:'review_required',valid_event_count:matches.length,invalidated_event_count:0,matched_events:matches.map(m=>{const a=events.find(e=>e.event_id===m.event_id);return {...a,event_status:a.status,is_valid_evidence:true,vision_evidence:a.evidence.map(e=>({...e,status:'confirmed',detections:[]}))}})}]:[],total_plans:matches.length?1:0,from_date:url.searchParams.get('from_date'),to_date:url.searchParams.get('to_date'),generated_at:date});
   if(api==='/farming-plans')return list([plan]);
   if(api==='/farming-plans/plan1'&&method==='PATCH'){Object.assign(plan,body);return json(plan)}
   if(api==='/farming-plans/plan1')return json(plan);
   if(api.endsWith('/cancel')){plan.status='cancelled';return json(plan)}
   if(api.endsWith('/match-candidates'))return list(events.filter(e=>e.status==='confirmed'));
   if(api.endsWith('/matches')){if(method==='POST'){matches.push({match_id:'m1',plan_id:'plan1',event_id:body.event_id,event_title:'다른 활동',event_status:'confirmed',event_started_at:date,activity_type:'machinery_work'});return json(matches[0],201)}return list(matches)}
   if(api.endsWith('/assessment-preview'))return json({plan_id:api.split('/')[2],phase:'monitoring',valid_event_count:matches.length,invalidated_event_count:0,valid_event_ids:matches.map(m=>m.event_id),final_assessment:null});
   if(api.endsWith('/assessments'))return list([]);
   return list([]);
  });
  async function go(where){await p.goto(base+'/#/'+where);await p.getByRole('button',{name:'로그아웃'}).waitFor()}
  async function detail(title){
    const back = p.getByRole('button',{name:'영농활동 목록으로',exact:true});
    if(await back.isVisible()) await back.click();
    await p.locator('.workflow-list > li').filter({hasText:title}).getByRole('button',{name:/^(활동 상세|검토하기)$/}).click();await p.getByRole('region',{name:'영농활동 상세',exact:true}).getByRole('heading',{name:title,exact:true}).waitFor()}
  async function close(){assert.deepEqual(errors,[]);await context.close()}
  return {p,writes,go,detail,close,failOnce,store,context,setRole:value=>{activeRole=value}};
 }
 try {
  {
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
   await s.go('compliance-report?review=1')
   await p.getByRole('button',{name:'보고서 검토·서명',exact:true}).click()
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
   results.push('signature dialog: mouse, touch, clearing, explicit consent, replacement, stale hash recovery, no approval writes')
  }
  {
   const s=await session('INSPECTOR'),{p}=s
   const approvalPath='/farming-plans/reports/archive/report1/approval'
   s.store.signatures={INSPECTOR:signatures.REGISTERED_SIGNATURE_GET.body}
   let reads=0
   p.on('request',req=>{if(req.method()==='GET' && req.url().endsWith('/report-signature'))reads++})
   await s.go('compliance-report?review=1')
   await p.getByRole('button',{name:'보고서 검토·서명',exact:true}).click()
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
   results.push('approval conflict and 503: refresh, renewed consent, no auto retry, 201 waits for matching history')
  }
  {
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
   await s.go('compliance-report?review=1')
   await p.getByRole('button',{name:'보고서 검토·서명',exact:true}).click()
   await p.getByRole('button',{name:'보고서 승인',exact:true}).click()
   const modal=p.getByRole('dialog',{name:'1차 검토 승인 서명'})
   await modal.getByRole('checkbox').check()
   await modal.getByRole('button',{name:'승인 확정',exact:true}).click()
   await p.getByRole('group',{name:'보고서 승인 상태'}).getByText('최종 승인 대기').waitFor()
   assert.equal(await p.getByRole('button',{name:'보고서 승인',exact:true}).count(),0)
   assert.equal(attempts,1)
   await s.close()
   results.push('lost approval response: server history confirms the decision without a second POST')
  }
  {
   const s=await session('PLANT_OPERATOR'),{p}=s;await s.go('my-compliance');
   await p.getByRole('button',{name:'영농활동 등록',exact:true}).click();await p.getByLabel('활동 제목',{exact:true}).fill('새 경운 작업');
   await p.getByLabel('증빙 free',{exact:true}).waitFor();
   for(const id of ['used','own','wrong','pending','review'])assert.equal(await p.getByLabel('증빙 '+id,{exact:true}).count(),0);
   await p.getByLabel('증빙 free',{exact:true}).check();await p.getByRole('button',{name:'활동 제출',exact:true}).click();
   await p.getByText('영농활동을 제출했습니다. 검수자가 증빙과 활동을 검토하고 계획에 연결할 수 있습니다.',{exact:true}).waitFor();
   assert.equal(s.writes.filter(w=>w.api==='/farming-activities').length,1);
   assert.equal(await p.getByRole('button',{name:'활동 검토 저장',exact:true}).count(),0);
   await s.detail('반려된 경운 작업');await p.getByRole('button',{name:'영농활동 수정 및 재제출',exact:true}).click();
   await p.getByRole('region',{name:'영농활동 수정 및 재제출',exact:true}).getByText('제목을 정정해 주세요',{exact:true}).waitFor();
   await p.getByLabel('증빙 own',{exact:true}).waitFor();assert.equal(await p.getByLabel('증빙 own',{exact:true}).isChecked(),true);
   await p.getByLabel('활동 제목',{exact:true}).fill('정정한 경운 작업');
   s.failOnce('/farming-activities/returned',409);await p.getByRole('button',{name:'수정 후 재제출',exact:true}).click();await p.getByText('상태가 변경되었습니다. 새로 조회해 주세요.',{exact:true}).waitFor();
   await p.getByRole('button',{name:'수정 후 재제출',exact:true}).click();await p.getByText('영농활동을 제출했습니다. 검수자가 증빙과 활동을 검토하고 계획에 연결할 수 있습니다.',{exact:true}).waitFor();
   const last=s.writes.at(-1);assert.equal(last.method,'PATCH');assert.equal(last.api,'/farming-activities/returned');assert.deepEqual(Object.keys(last.body).sort(),['activity_type','analysis_ids','description','title']);
   await p.getByRole('region',{name:'검토 이력',exact:true}).getByText('제목을 정정해 주세요',{exact:true}).waitFor();
   assert.doesNotMatch(await p.getByRole('region',{name:'검토 이력',exact:true}).innerText(), /검토자 ID|inspector/i);
   assert.equal(await p.getByRole('button',{name:'영농활동 수정 및 재제출',exact:true}).count(),0);
   await s.go('compliance-report');await p.getByRole('link',{name:'보관 보고서 검토·다운로드'}).click();await p.getByText('승인 · 서명 확인',{exact:true}).click();await p.getByRole('region',{name:'보고서 승인 및 서명',exact:true}).getByText('검토 대기',{exact:true}).waitFor();assert.equal(await p.getByRole('button',{name:'보고서 승인',exact:true}).count(),0);
   await s.close();results.push('operator: eligible evidence, create, 409, same-event resubmit, preserved history, no self-review/approval');
  }
  {
   const s=await session('INSPECTOR'),{p}=s;await s.go('my-compliance');assert.equal(await p.getByRole('button',{name:'영농활동 등록',exact:true}).count(),0);
   await s.detail('반려된 경운 작업');assert.equal(await p.getByRole('button',{name:'영농활동 수정 및 재제출',exact:true}).count(),0);
   await s.detail('검토할 작업');await p.getByLabel('활동 검토 결과',{exact:true}).selectOption('cancelled');assert.equal(await p.getByRole('button',{name:'활동 검토 저장',exact:true}).isDisabled(),true);
   await p.getByLabel('활동 검토 의견',{exact:true}).fill('증빙 보완 필요');s.failOnce('/farming-activities/draft1/review',403);
   await p.getByRole('button',{name:'활동 검토 저장',exact:true}).click();await p.getByRole('alert').filter({hasText:'권한이 없습니다'}).waitFor();
   s.failOnce('/farming-activities/draft1/review',422)
   await p.getByRole('button',{name:'활동 검토 저장',exact:true}).click()
   await p.getByRole('alert').filter({hasText:'검토 의견을 확인해 주세요.'}).waitFor()
   assert.equal(s.store.reviews.draft1.length,0)
   await p.getByRole('button',{name:'활동 검토 저장',exact:true}).click();await p.getByText('반려 사유',{exact:true}).waitFor();assert.equal(await p.getByRole('button',{name:'활동 검토 저장',exact:true}).count(),0);
   await s.go('compliance-report');await p.getByRole('button',{name:'보고서 검토·서명',exact:true}).click();await p.getByRole('region',{name:'보고서 승인 및 서명',exact:true}).getByText('검토 대기',{exact:true}).waitFor();
   await p.getByRole('button',{name:'보고서 반려',exact:true}).click();assert.equal(await p.getByRole('button',{name:'반려 확정',exact:true}).isDisabled(),true);
   await p.getByLabel('보고서 검토 의견',{exact:true}).fill('보고서 증빙 확인 필요')
   s.failOnce('/farming-plans/reports/archive/report1/approval',409)
   await p.getByRole('button',{name:'반려 확정',exact:true}).click()
   await p.getByText('보고서 상태가 변경되었습니다. 최신 이력을 확인해 주세요.').waitFor()
   await p.getByRole('button',{name:'보고서 반려',exact:true}).click()
   await p.getByLabel('보고서 검토 의견').fill('처리 결과 확인')
   s.failOnce('/farming-plans/reports/archive/report1/approval',503)
   await p.getByRole('button',{name:'반려 확정',exact:true}).click()
   await p.getByText('처리 결과를 확인하지 못했습니다. 다시 제출하기 전에 이력을 새로 조회해 주세요.').waitFor()
   await p.getByRole('button',{name:'보고서 반려',exact:true}).click()
   assert.equal(await p.getByRole('button',{name:'반려 확정',exact:true}).isDisabled(),true)
   assert.equal(s.writes.filter(w=>w.api.endsWith('/approval')).length,2)
   await p.getByLabel('보고서 검토 의견',{exact:true}).fill('보고서 증빙 확인 필요')
   await p.getByRole('button',{name:'반려 확정',exact:true}).click()
   await p.getByText('1차 검토 · 반려 · 실제 검토자 / 점검자',{exact:true}).waitFor()
   assert.equal(await p.getByRole('button',{name:'보고서 승인',exact:true}).count(),0)
   assert.equal(s.writes.filter(w=>w.api.endsWith('/approval')).length,3)
   if(process.env.TASK_SCREENSHOTS) {
    await p.getByRole('region',{name:'보고서 승인 및 서명',exact:true}).screenshot({path:path.join(process.env.TASK_SCREENSHOTS,'report-approval.png')});
    await p.setViewportSize({width:390,height:844});
    await p.waitForFunction(()=>document.querySelector('.sidebar').getBoundingClientRect().right <= 1);
    await p.getByRole('region',{name:'보고서 승인 및 서명',exact:true}).screenshot({path:path.join(process.env.TASK_SCREENSHOTS,'report-approval-mobile.png')});
    await p.setViewportSize({width:1440,height:1000});
   }
   await s.go('cctv');await p.getByRole('button',{name:'결과 확인',exact:true}).first().click();await p.getByText('AI 증빙 검토 완료',{exact:true}).waitFor();await p.getByRole('button',{name:'원본 이미지',exact:true}).click();await p.getByText('저장된 증빙 이미지가 없습니다.',{exact:true}).waitFor();
   assert.equal(await p.getByRole('button',{name:'현재 프레임 분석',exact:true}).count(),0);
   assert.equal(await p.getByLabel('영상 검토 결과').count(),0);
   await s.close();results.push('inspector: cannot edit, rejection required, 403, report rejection identity/history, Vision review history/source image');
  }
  {
   const s=await session('SYS_ADMIN'),{p}=s;await s.go('plan-assessment');await p.getByRole('button',{name:'계획 수정',exact:true}).click();await p.getByLabel('수정 계획명',{exact:true}).fill('수정 계획');await p.getByRole('button',{name:'계획 수정 저장',exact:true}).click();await p.getByRole('heading',{name:'수정 계획',exact:true}).waitFor();
   await p.getByRole('button',{name:'확정된 영농활동 연결',exact:true}).click();await p.getByLabel('연결할 활동',{exact:true}).selectOption('other');await p.getByRole('button',{name:'활동 연결',exact:true}).click();await p.getByText('연결된 활동 · 증빙 (1건)',{exact:true}).waitFor();
   await p.getByRole('button',{name:'계획 취소',exact:true}).click();await p.getByRole('button',{name:'계획 취소 확정',exact:true}).click();await p.getByText('취소되었거나 평가에서 제외된 계획입니다. 기존 평가 이력만 확인할 수 있습니다.',{exact:true}).waitFor();
   assert.equal(await p.getByRole('button',{name:'계획 수정',exact:true}).count(),0);assert.deepEqual(s.writes.map(w=>[w.method,w.api]),[['PATCH','/farming-plans/plan1'],['POST','/farming-plans/plan1/matches'],['PATCH','/farming-plans/plan1/cancel']]);
   await s.close();results.push('admin: plan edit, confirmed event matching, cancel and read-only cancelled state');
  }
  {
   const s=await session('VIEWER'),{p}=s;await s.go('my-compliance');await s.detail('반려된 경운 작업');assert.equal(await p.getByRole('button',{name:'영농활동 등록',exact:true}).count(),0);assert.equal(await p.getByRole('button',{name:'영농활동 수정 및 재제출',exact:true}).count(),0);
   await s.go('plan-assessment');await p.getByRole('heading',{name:'검증 계획',exact:true}).waitFor();assert.equal(await p.getByRole('button',{name:'계획 수정',exact:true}).count(),0);assert.deepEqual(s.writes,[]);await s.close();results.push('viewer: read-only activity and plan screens');
  }
  {
   const operator=await session('PLANT_OPERATOR'),p=operator.p;
   await operator.go('plan-assessment?plant=p1&plan=plan1');
   await p.getByRole('link',{name:'이 계획의 활동 등록',exact:true}).click();
   await p.getByLabel('활동 제목',{exact:true}).waitFor();
   assert.equal(await p.getByLabel('작성 기준 계획',{exact:true}).inputValue(),'plan1');
   assert.equal(await p.getByLabel('활동 작업 유형',{exact:true}).inputValue(),'machinery_work');
   assert.equal(await p.getByLabel('활동 작업 유형',{exact:true}).isDisabled(),true);
   await p.getByLabel('활동 제목',{exact:true}).fill('계획 연결 통합 테스트');
   await p.getByLabel('증빙 free',{exact:true}).check();
   if(process.env.TASK_SCREENSHOTS)await p.getByRole('region',{name:'영농활동 등록',exact:true}).screenshot({path:path.join(process.env.TASK_SCREENSHOTS,'plan-activity-create.png')});
   await p.getByRole('button',{name:'활동 제출',exact:true}).click();
   await p.getByRole('region',{name:'영농활동 상세',exact:true}).getByRole('heading',{name:'계획 연결 통합 테스트',exact:true}).waitFor();
   const inspector=await session('INSPECTOR',operator.store),review=inspector.p;
   await inspector.go('my-compliance?plant=p1&plan=plan1&activity=new-event');
   await review.getByLabel('활동 검토 결과',{exact:true}).selectOption('confirmed');
   assert.equal(await review.getByLabel('활동 연결 계획',{exact:true}).count(),0);
   await review.getByRole('button',{name:'활동 검토 저장',exact:true}).click();
   await review.getByText('연결된 계획: 검증 계획',{exact:true}).waitFor();
   assert.equal(inspector.writes.filter(w=>w.api==='/farming-activities/new-event/review').length,1);
   assert.equal(operator.store.matches[0].event_id,'new-event');
   assert.deepEqual(inspector.writes.map(w=>w.api),['/farming-activities/new-event/review']);
   if(process.env.TASK_SCREENSHOTS)await review.getByRole('region',{name:'영농활동 상세',exact:true}).screenshot({path:path.join(process.env.TASK_SCREENSHOTS,'activity-linked-review.png')});
   await p.reload();await p.getByText('계획 연결 완료',{exact:true}).waitFor();
   await p.getByRole('region',{name:'영농활동 상세',exact:true}).getByRole('link',{name:'계획 상세',exact:false}).click();
   await p.getByText('연결된 활동 · 증빙 (1건)',{exact:true}).waitFor();
   await p.getByRole('link',{name:'이 기간의 보고서',exact:true}).click();
   assert.equal(await p.getByLabel('시작일',{exact:true}).inputValue(),'2026-10-01');
   assert.equal(await p.getByLabel('종료일',{exact:true}).inputValue(),'2026-10-31');
   await p.getByRole('button',{name:'PDF 보고서 생성',exact:true}).click();
   await p.getByText('PDF 보고서를 생성하여 보관했습니다.',{exact:false}).waitFor();
   await inspector.go('compliance-report?plant=p1&from=2026-10-01&to=2026-10-31');
   await review.getByRole('link',{name:'보관 보고서 검토·다운로드'}).click();
   await review.getByRole('button',{name:'보고서 검토·서명',exact:true}).click();
   operator.store.signatures={INSPECTOR:signatures.GET_EMPTY_inspector.body,ADMINISTRATIVE_ADMIN:signatures.LOCAL_ADMIN_REGISTRATION.body}
   await review.getByLabel('보고서 검토 의견').fill('계획 및 증빙 확인')
   await review.getByRole('button',{name:'보고서 승인',exact:true}).click()
   const first=review.getByRole('dialog',{name:'1차 검토 승인 서명'})
   const pad=first.locator('canvas')
   await pad.waitFor()
   const bounds=await pad.boundingBox()
   await review.mouse.move(bounds.x+10,bounds.y+10)
   await review.mouse.down()
   await review.mouse.move(bounds.x+150,bounds.y+50,{steps:8})
   await review.mouse.up()
   const submit=first.getByRole('button',{name:'승인 확정',exact:true})
   assert.ok(await submit.isDisabled())
   await first.getByRole('checkbox').check()
   assert.equal(inspector.writes.filter(w=>w.api.endsWith('/approval')).length,0)
   await submit.evaluate(button=>{button.click();button.click()})
   await review.getByRole('group',{name:'보고서 승인 상태'}).getByText('최종 승인 대기').waitFor()
   assert.equal(inspector.writes.filter(w=>w.api.endsWith('/approval')).length,1)
   assert.equal(inspector.writes.filter(w=>w.api.endsWith('/report-signature')).length,0)
   assert.equal(operator.store.approvals[0].comment,'계획 및 증빙 확인')
   assert.equal(await review.getByRole('button',{name:'최종 서명 PDF 다운로드'}).count(),0)
   const final=await session('ADMINISTRATIVE_ADMIN',operator.store)
   await final.go('compliance-report?review=1')
   await final.p.getByRole('button',{name:'최종 승인 대상 확인'}).click()
   await final.p.getByRole('button',{name:'최종 승인',exact:true}).click()
   const finalSignature=final.p.getByRole('dialog',{name:'최종 승인 서명'})
   await finalSignature.getByRole('img',{name:'저장된 서명'}).waitFor()
   assert.equal(await finalSignature.getByRole('checkbox').isChecked(),false)
   const confirmFinal=finalSignature.getByRole('button',{name:'최종 승인 확정'})
   assert.ok(await confirmFinal.isDisabled())
   await finalSignature.getByRole('checkbox').check()
   await confirmFinal.click()
   await final.p.getByRole('group',{name:'보고서 승인 상태'}).getByText('승인 완료').waitFor()
   await final.p.getByRole('button',{name:'최종 서명 PDF 다운로드'}).waitFor()
   assert.equal(final.writes.length,1)
   assert.equal(operator.store.approvals.length,2)
   await final.close()
   const rejectFinal=await session('ADMINISTRATIVE_ADMIN',{...operator.store,approvals:operator.store.approvals.slice(1)})
   await rejectFinal.go('compliance-report?review=1')
   await rejectFinal.p.getByRole('button',{name:'최종 승인 대상 확인'}).click()
   await rejectFinal.p.getByRole('button',{name:'보고서 반려',exact:true}).click()
   await rejectFinal.p.getByLabel('보고서 검토 의견').fill('최종 검토 의견')
   await rejectFinal.p.getByRole('button',{name:'반려 확정',exact:true}).click()
   await rejectFinal.p.getByText('최종 승인 반려',{exact:true}).waitFor()
   await rejectFinal.close()
   await p.getByRole('link',{name:'보관 보고서 검토·다운로드'}).click();await p.getByRole('group',{name:'보고서 승인 상태',exact:true}).getByText('승인 완료',{exact:true}).waitFor();
   const downloadEvent=p.waitForEvent('download');await p.getByRole('button',{name:'PDF 다운로드',exact:true}).first().click();assert.equal((await downloadEvent).suggestedFilename(),'영농이행 점검 보고서_2026-10.pdf');
   const admin=await session('SYS_ADMIN',operator.store);await admin.go('my-compliance?plant=p1&activity=new-event');await admin.p.getByText('계획 연결 완료',{exact:true}).waitFor();assert.deepEqual(admin.writes,[]);
   await admin.go('plan-assessment?plant=p1&plan=plan1');await admin.p.getByRole('button',{name:'계획 수정',exact:true}).click();await admin.p.getByLabel('수정 작업 유형',{exact:true}).selectOption('harvesting');await admin.p.getByRole('button',{name:'계획 수정 저장',exact:true}).click();await admin.p.getByRole('alert').filter({hasText:'이미 연결된 확정 활동과 맞지 않습니다'}).waitFor();assert.deepEqual(admin.writes,[]);
   await operator.close();await inspector.close();await admin.close();
   results.push('integrated: operator plan-to-activity, inspector approval + atomic plan match, shared persisted links, plan-period report generation, two-stage signed approval, final rejection and server history, operator download, admin read-only verification');
  }
  {
   const s=await session('PLANT_OPERATOR'),{p}=s;
   s.store.plan.planned_start_date='2999-11-02';s.store.plan.planned_end_date='2999-11-02';
   await s.go('plan-assessment?plant=p1&plan=plan1');await p.getByRole('link',{name:'이 계획의 활동 등록',exact:true}).click();
   await p.getByLabel('증빙 free',{exact:true}).check();await p.getByRole('alert').filter({hasText:'계획 기간'}).waitFor();assert.equal(await p.getByRole('button',{name:'활동 제출',exact:true}).isDisabled(),true);assert.deepEqual(s.writes,[]);await s.close();
   const inspector=await session('INSPECTOR');inspector.store.plan.planned_start_date='2999-11-02';inspector.store.plan.planned_end_date='2999-11-02';await inspector.go('plan-assessment?plant=p1&plan=plan1');await inspector.p.getByRole('region',{name:'평가 조회'}).waitFor();assert.equal(await inspector.p.getByLabel('평가 결과',{exact:true}).count(),0);assert.equal(await inspector.p.getByRole('button',{name:'확정된 영농활동 연결'}).count(),0);assert.deepEqual(inspector.writes,[]);await inspector.close();
   results.push('validation: mismatched evidence dates blocked before submission, inspector has read-only assessment and match data, linked-plan incompatible edits blocked without writes');
  }
  {
   const s=await session('PLANT_OPERATOR'),{p}=s;await s.go('my-compliance');await p.getByRole('button',{name:'영농활동 등록',exact:true}).waitFor();
   const second=await s.context.newPage();await second.goto(base+'/');
   for(const role of ['INSPECTOR','ADMINISTRATIVE_ADMIN','SYS_ADMIN']){
    s.setRole(role);
    await second.evaluate(role=>localStorage.setItem('dongyang_token',role+'-other-tab'),role);
    await p.getByText(/사용할 계정으로 다시 로그인/).waitFor();
    assert.equal(await p.getByRole('button',{name:'로그아웃'}).count(),0);
    assert.equal(await p.getByRole('button',{name:'영농활동 등록',exact:true}).count(),0);
    assert.equal(await p.getByText(role+' · 검증 사용자',{exact:true}).count(),0);
    await p.reload();
    await p.getByText(/사용할 계정으로 다시 로그인/).waitFor();
    assert.equal(await p.getByRole('button',{name:'로그아웃'}).count(),0);
    await p.locator('input[type=email]').fill(role+'@fixture.local');
    await p.locator('input[type=password]').fill('fixture');
    await p.getByRole('button',{name:/관제 시스템 접속/}).click();
    await p.getByText(role+' · 검증 사용자',{exact:true}).waitFor();
    const nav=p.locator('.sidebar');
    assert.equal(await nav.getByRole('link',{name:'보고서 최종 승인',exact:true}).count(),Number(role==='ADMINISTRATIVE_ADMIN'));
    assert.equal(await nav.getByRole('link',{name:'영농활동 검토',exact:true}).count(),Number(role==='INSPECTOR'));
    assert.equal(await p.getByRole('button',{name:'영농활동 등록',exact:true}).count(),0);
   }
   assert.deepEqual(s.writes.map(w=>w.api),['/auth/login','/auth/login','/auth/login']);await s.close();
   results.push('cross-tab: account changes clear previous controls and require login even after reload');
  }
  {
   {
    const role='INSPECTOR';
    const s=await session(role),{p}=s;await s.go('oversight');
    const tasks=p.getByRole('region',{name:'현장관리자 검토 업무',exact:true});await tasks.waitFor();
    await tasks.getByRole('link',{name:/^수행 기록 검토/}).waitFor();
    if(process.env.TASK_SCREENSHOTS&&role==='INSPECTOR')await tasks.screenshot({path:path.join(process.env.TASK_SCREENSHOTS,'reviewer-task-entry.png')});
    await tasks.getByRole('link',{name:/^수행 기록 검토/}).click();
    await p.getByRole('group',{name:'수행 기록 상태',exact:true}).getByRole('button',{name:/검토 대기/,pressed:true}).waitFor();
    await p.locator('.sidebar').getByRole('link',{name:'영농활동 검토',exact:true}).click();
    await p.getByRole('group',{name:'영농활동 검토 분류',exact:true}).waitFor();
    assert.equal(await p.getByLabel('활동 상태 필터',{exact:true}).inputValue(),'draft');
    assert.equal(await p.locator('.workflow-list > li').count(),1);
    await p.getByRole('button',{name:'검토하기',exact:true}).click();
    await p.getByLabel('활동 검토 결과',{exact:true}).waitFor();
    await p.getByRole('button',{name:'검토 결과 입력으로 이동',exact:true}).click();
    assert.equal(await p.getByLabel('활동 검토 결과',{exact:true}).isVisible(),true);
    await p.locator('.sidebar').getByRole('link',{name:'보고서 검토·서명',exact:true}).click();
    await p.getByRole('heading',{name:'검토할 PDF 보고서',exact:true}).waitFor();
    assert.equal(await p.getByRole('region',{name:'보고서 조회 결과',exact:true}).count(),0);
    await p.getByRole('button',{name:'보고서 검토·서명',exact:true}).click();
    await p.getByRole('button',{name:'보고서 승인',exact:true}).waitFor();
    await p.getByRole('button',{name:'보고서 승인',exact:true}).click();
    await p.getByText('내 서명 응답 형식이 확인되지 않아 승인할 수 없습니다.').waitFor();
    if(process.env.TASK_SCREENSHOTS&&role==='INSPECTOR')await p.getByRole('region',{name:'보고서 승인 및 서명',exact:true}).screenshot({path:path.join(process.env.TASK_SCREENSHOTS,'report-review-entry.png')});
    assert.deepEqual(s.writes,[]);await s.close();
   }
   for(const role of ['SYS_ADMIN','PLANT_OPERATOR','VIEWER']) {
    const s=await session(role),{p}=s;await s.go('oversight');
    assert.equal(await p.getByRole('region',{name:'현장관리자 검토 업무',exact:true}).count(),0);
    assert.equal(await p.locator('.sidebar').getByRole('link',{name:'보고서 검토·서명',exact:true}).count(),0);
    assert.equal(await p.locator('.sidebar').getByRole('link',{name:'영농활동 검토',exact:true}).count(),0);
    await s.go('compliance-report?review=1');
    await p.getByRole('region',{name:'보관된 PDF 보고서',exact:true}).waitFor();
    await p.getByRole('button',{name:'승인 · 서명 확인',exact:true}).click();
    await p.getByRole('region',{name:'보고서 승인 및 서명',exact:true}).getByText('검토 대기',{exact:true}).waitFor();
    assert.equal(await p.getByRole('button',{name:'보고서 승인',exact:true}).count(),0);
    assert.equal(await p.getByRole('button',{name:'보고서 반려',exact:true}).count(),0);
    assert.deepEqual(s.writes,[]);await s.close();
   }
   results.push('review discoverability: inspector dashboard shortcuts, pending activity queue, direct evidence/review entry, archive-first PDF review entry, no reviewer controls for system admin/operator/viewer');
  }
  console.log(JSON.stringify({passed:results},null,2));
 } finally {await browser.close();await new Promise(r=>server.close(r))}
})().catch(e=>{console.error(e);process.exitCode=1});
