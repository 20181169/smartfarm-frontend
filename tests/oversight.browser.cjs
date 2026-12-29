// Run against the built app with Playwright. All network requests are intercepted.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const root = path.resolve(__dirname, '../dist')
const base = 'http://localhost:9022'
const plants = [
  { plant_id: 'a', name: '가온 발전소', address: '강원', capacity_kw: 100, status: 'ACTIVE' },
  { plant_id: 'b', name: '나래 발전소', address: '경기', capacity_kw: 200, status: 'ACTIVE' },
]
const permissions = ['plant:read', 'dashboard:read', 'telemetry:read', 'vision:read', 'farming_activity:read',
  'farming_activity:review', 'farming_assessment:read', 'report:read', 'report:review', 'report:final_approve']
const { checksum, approvalRecord } = require('./report-fixtures.cjs')
const timestamp = '2026-12-20T02:00:00Z'
const approval = approvalRecord('r-b', 'review', 'approved', '점검자', timestamp)

async function run() {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.BROWSER_EXECUTABLE })
  try {
    for (const role of ['INSPECTOR', 'ADMINISTRATIVE_ADMIN', 'CENTRAL_ADMIN', 'VIEWER']) {
      const context = await browser.newContext({ viewport: { width: 1440, height: 960 } })
      const page = await context.newPage()
      const errors = [], writes = [], protectedRequests = []
      let failHistory = false, updated = false
      page.setDefaultTimeout(8000)
      page.on('pageerror', error => errors.push(error.message))
      let loginCount = 0
      let accountId = role
      await page.addInitScript(() => {
        localStorage.setItem('dongyang_token', 'fixture')
        // Use an in-memory stand-in for the browser password manager.
        let saved
        navigator.credentials.store = async credential => { saved = credential }
        navigator.credentials.get = async () => saved
      })
      await context.route('**/*', async route => {
        const request = route.request()
        const url = new URL(request.url())
        if (url.origin !== base) return route.abort()
        const uri = url.pathname
        if (!uri.startsWith('/api/v1/')) {
          const file = path.resolve(root, uri === '/' ? 'index.html' : '.' + uri)
          if (!file.startsWith(root + path.sep) || !fs.existsSync(file)) return route.abort()
          return route.fulfill({ path: file })
        }
        if (uri === '/api/v1/auth/login' && request.method() === 'POST') {
          assert.deepEqual(request.postDataJSON(), { email: 'user@fixture.local', password: 'fake-password' })
          loginCount++
          return route.fulfill({ json: { access_token: 'fixture-token' } })
        }
        if (request.method() !== 'GET') { writes.push(uri); return route.abort() }
        if (/^\/api\/v1\/(roles|permissions|users|user-scopes)(\/|$)/.test(uri)) {
          protectedRequests.push(uri)
          return route.fulfill({ status: 403 })
        }
        const plant_id = url.searchParams.get('plant_id')
        const respond = data => route.fulfill({ json: { data } })
        const list = items => respond({ items, total: items.length })
        if (uri.endsWith('/auth/me')) return respond({ user_id: accountId, role_code: role, role_name: role, name: '테스트', permissions })
        if (uri.endsWith('/plants')) return list(plants)
        if (uri.endsWith('/overview')) {
          const id = uri.split('/').at(-2)
          return respond({ plant: { plant_id: id }, devices: { inverters: 1, cameras: id === 'a' ? 0 : 2 },
            data_status: { last_updated_at: timestamp }, collector_health: { overall_status: 'HEALTHY' } })
        }
        if (uri.endsWith('/inverter/latest') || uri.endsWith('/inverter/history')) {
          return list([{ device_id: 'd-' + plant_id, grid_power_kw: plant_id === 'a' ? 0 : 20, grid_frequency_hz: 60,
            measured_at: timestamp, corrected_energy_wh: 123000 }])
        }
        if (uri.endsWith('/assessment-summary')) return respond({ plant_id, total_plans: 2, assessment_counts: { fulfilled: 1 } })
        if (uri.endsWith('/farming-activities/e-b')) return respond({ event_id: 'e-b', plant_id: 'b',
          title: '파종', status: 'draft', started_at: timestamp, updated_at: timestamp, evidence: [], evidence_count: 0 })
        if (uri.endsWith('/farming-activities')) return list([{ event_id: 'e-' + plant_id, plant_id,
          status: updated ? 'confirmed' : 'draft', title: '파종', started_at: timestamp, updated_at: timestamp, evidence_count: 1 }])
        const report = id => ({ plant_id: id, report_id: 'r-' + id, checksum_sha256: checksum, period: '2026-12', issued_at: timestamp })
        if (uri.endsWith('/archive')) return list([report(plant_id)])
        if (uri.endsWith('/archive/r-a')) return respond(report('a'))
        if (uri.endsWith('/archive/r-b')) return respond(report('b'))
        if (uri.endsWith('/archive/legacy')) return respond({ ...report('b'), report_id: 'legacy' })
        if (uri.endsWith('/archive/forbidden')) return route.fulfill({ status: 403 })
        if (uri.endsWith('/archive/missing')) return route.fulfill({ status: 404 })
        if (uri.endsWith('/archive/foreign')) return respond({ ...report('a'), report_id: 'foreign' })
        if (uri.endsWith('/approval')) {
          if (failHistory) return route.fulfill({ status: 403 })
          const report_id = uri.split('/').at(-2)
          if (report_id === 'legacy') {
            const legacy = { ...approval, report_id, approval_stage: 'legacy' }
            return respond({ report_id, has_legacy_history: true, review: null, final: null,
              latest: legacy, items: [legacy], total: 1 })
          }
          const review = report_id === 'r-b' ? approval : null
          return respond({ report_id, workflow_status: review ? 'pending_final_approval' : 'pending_review',
            review, final: null, latest: review, items: review ? [review] : [], total: review ? 1 : 0 })
        }
        return list([])
      })
      await page.goto(base + '/#/oversight')
      const cards = page.locator('.review-card')
      await cards.nth(2).getByText('1건', { exact: true }).waitFor()
      assert.deepEqual(await cards.locator('strong').allTextContents(), ['2건', '1건', '1건'])
      assert.deepEqual(await cards.evaluateAll(nodes => nodes.map(node => node.dataset.actionable === 'true')),
        [role === 'INSPECTOR', role === 'INSPECTOR', role === 'ADMINISTRATIVE_ADMIN'])
      const summary = page.locator('.oversight-summary')
      await summary.getByText('20 kW', { exact: true }).waitFor()
      assert.equal(await summary.getByText('50 %', { exact: true }).count(), 1)
      const list = page.locator('.oversight-plants')
      await list.getByRole('button', { name: /가온 발전소/ }).click()
      await page.getByRole('img', { name: /출력 그래프/ }).waitFor()
      await page.getByRole('button', { name: '발전소 상세 닫기' }).click()
      await list.getByRole('button', { name: '표', exact: true }).click()
      await list.getByRole('button', { name: /현재 출력/ }).click()
      assert.match(await list.locator('tbody tr').first().innerText(), /가온 발전소/)
      await list.getByRole('searchbox').fill('경기')
      assert.equal(await list.locator('tbody tr').count(), 1)
      await list.getByRole('searchbox').fill('')
      for (const width of [1024, 390]) {
        await page.setViewportSize({ width, height: 844 })
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'overflow at ' + width)
      }
      await page.setViewportSize({ width: 1440, height: 960 })
      if (role === 'INSPECTOR') {
        await cards.first().click()
        await page.getByText('2건', { exact: true }).waitFor()
        await page.getByRole('searchbox').fill('나래')
        assert.equal(await page.locator('.workflow-list li').count(), 1)
        await page.getByRole('link', { name: '통합관제', exact: true }).click()
        await cards.nth(1).click()
        await page.getByText('1건', { exact: true }).waitFor()
        await page.locator('.workflow-list').getByText('가온 발전소', { exact: false }).waitFor()
        await page.getByRole('link', { name: '통합관제', exact: true }).click()
        updated = true
        failHistory = true
        await page.evaluate(() => window.dispatchEvent(new Event('smartfarm:review-changed')))
        await cards.first().getByText('0건', { exact: true }).waitFor()
        await cards.nth(1).getByText('집계 미제공', { exact: true }).waitFor()
        assert.equal(await cards.nth(2).getByText('집계 미제공', { exact: true }).count(), 1)
      } else {
        await cards.nth(2).click()
        await page.locator('.workflow-list').getByRole('link').click()
        await page.getByRole('group', { name: '보고서 승인 상태' }).getByText('최종 승인 대기').waitFor()
        assert.equal(await page.getByRole('button', { name: '보고서 승인', exact: true }).count(), 0)
        if (role === 'ADMINISTRATIVE_ADMIN') {
          await page.getByRole('button', { name: '최종 승인', exact: true }).waitFor()
        } else {
          assert.equal(await page.getByRole('button', { name: '최종 승인', exact: true }).count(), 0)
        }
        assert.equal(await page.getByRole('button', { name: '최종 서명 PDF 다운로드' }).count(), 0)
      }
      failHistory = false
      for (const path of ['compliance-report?review=1', 'farming-workspace?tab=reports']) {
        await page.goto(base + '/#/' + path)
        const summary = page.getByRole('group', { name: '보고서 상태별 요약' })
        const range = page.getByLabel('보고서 검색 범위')
        await range.selectOption('all')
        await summary.getByRole('button', { name: /최종 승인 대기 1건/ }).waitFor()
        assert.deepEqual(await summary.locator('strong').allTextContents(), ['1건', '1건', '0건', '0건'])
        await page.getByLabel('보고서 검색', { exact: true }).fill('나래 발전소')
        await page.getByRole('button', { name: '검색', exact: true }).click()
        const archive = page.locator('.report-archives > li, .fw-archive-row')
        await archive.getByText(/나래 발전소/).waitFor()
        assert.equal(await archive.count(), 1)
        await page.setViewportSize({ width: 390, height: 844 })
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
        await page.setViewportSize({ width: 1440, height: 960 })
        await archive.getByRole('button', { name: /검토·서명|최종 승인 대상 확인|승인 · 서명 확인|보고서 검토|상세 보기/ }).click()
        await page.getByRole('group', { name: '보고서 승인 상태' }).getByText('최종 승인 대기').waitFor()
        await page.getByRole('button', { name: '보고서 목록으로', exact: true }).click()
        await archive.getByText(/나래 발전소/).waitFor()
        assert.equal(await page.getByLabel('보고서 검색', { exact: true }).inputValue(), '나래 발전소')
        assert.equal(await range.inputValue(), 'all')
        failHistory = true
        await page.evaluate(() => window.dispatchEvent(new Event('smartfarm:review-changed')))
        await summary.getByText('집계 미제공').first().waitFor()
        assert.equal(await summary.getByText('집계 미제공').count(), 4)
        failHistory = false
      }
      // Direct links must not reuse a previous report or expose another plant's data.
      await page.goto(base + '/#/farming-workspace?tab=reports&reportPlant=outside&report=r-b')
      await page.getByText('이 발전소의 보고서에 접근할 수 없습니다.').waitFor()
      await page.goto(base + '/#/farming-workspace?tab=reports&plant=outside&report=foreign')
      await page.getByText('이 링크의 발전소에 접근할 수 없습니다.').waitFor()
      for (const [id, message] of [
        ['forbidden', '이 작업을 수행할 권한이 없습니다.'],
        ['missing', '대상 정보를 찾을 수 없습니다.'],
        ['foreign', '현재 발전소에서 이 보고서를 확인할 수 없습니다.'],
      ]) {
        await page.goto(base + '/#/farming-workspace?tab=reports&plant=b&report=' + id)
        await page.getByRole('alert').filter({ hasText: message }).waitFor()
        assert.equal(await page.getByRole('region', { name: '보고서 승인 및 서명' }).count(), 0)
      }
      if (role !== 'INSPECTOR') {
        await page.goto(base + '/#/farming-workspace?tab=reports&plant=b&report=legacy')
        await page.getByRole('group', { name: '보고서 승인 상태' }).getByText('상태 확인 필요').waitFor()
        assert.equal(await page.getByRole('button', { name: '최종 서명 PDF 다운로드' }).count(), 0)
        assert.equal(await page.getByRole('button', { name: '최종 승인', exact: true }).count(), 0)
      }
      await page.goto(base + '/#/my-compliance?plant=b&activity=e-b&review=1')
      await page.getByRole('region', { name: '운영 수행 기록 상세' }).waitFor()
      if (role === 'INSPECTOR') {
        await page.getByText('첨부 사진이 없어 이행 확인을 할 수 없습니다.').waitFor()
        assert.equal(await page.getByLabel('수행 기록 검토 결과').locator('option[value="confirmed"]').count(), 0)
        await page.getByLabel('수행 기록 검토 결과').selectOption('cancelled')
        await page.getByLabel('수행 기록 검토 의견').fill('   ')
        assert.ok(await page.getByRole('button', { name: '수행 기록 검토 저장' }).isDisabled())
      } else {
        assert.equal(await page.getByLabel('수행 기록 검토 결과', { exact: true }).count(), 0)
      }
      await page.goto(base + '/#/')
      await page.getByText('실시간 현재 출력', { exact: true }).waitFor()
      await page.getByText('발전 이력이 제공되지 않습니다.', { exact: true }).first().waitFor()
      assert.doesNotMatch(await page.locator('main').innerText(), /데모|샘플|NaN|undefined|Infinity/)
      assert.equal(await page.locator('main canvas').count(), 0)
      await page.getByRole('button', { name: '로그아웃' }).click()
      const login = page.getByRole('dialog', { name: '로그인' })
      await login.waitFor()
      await page.keyboard.press('Escape')
      await login.waitFor({ state: 'hidden' })
      await page.locator('main').getByRole('button', { name: '로그인' }).click()
      await page.locator('input[type=email]').waitFor()
      assert.equal(await page.getByText('데모 역할 선택').count(), 0)
      if (role === 'INSPECTOR') {
        await page.setViewportSize({ width: 390, height: 844 })
        const shortcut = login.getByRole('button', { name: '현장점검자', exact: true })
        assert.equal(await shortcut.count(), 0)
        await login.getByLabel('이메일', { exact: true }).fill('user@fixture.local')
        await login.getByLabel('비밀번호', { exact: true }).fill('fake-password')
        await login.getByRole('checkbox', { name: '개인 기기에서 바로 로그인 사용' }).check()
        await login.getByRole('button', { name: '로그인', exact: true }).click()
        const logout = page.getByRole('button', { name: '로그아웃', exact: true })
        await logout.waitFor()
        await logout.click()
        await shortcut.waitFor()
        assert.ok(await login.evaluate(el => el.scrollWidth <= el.clientWidth))
        const saved = await page.evaluate(() => localStorage.getItem('dongyang_quick_login'))
        assert.deepEqual(JSON.parse(saved), { INSPECTOR: role })
        await shortcut.click()
        await logout.waitFor()
        assert.equal(loginCount, 2)
        await logout.click()
        accountId = 'another-account'
        await shortcut.click()
        await login.getByText(/선택한 계정과 로그인 정보가 다릅니다/).waitFor()
        assert.equal(await logout.count(), 0)
        assert.equal(await page.evaluate(() => localStorage.getItem('dongyang_token')), null)
        await login.getByRole('button', { name: '현장점검자 바로 로그인 삭제' }).click()
        assert.equal(await shortcut.count(), 0)

        // Credentials saved before the app offered role shortcuts can be used directly.
        accountId = role
        const savedLogin = login.getByRole('button', { name: '저장된 계정으로 로그인', exact: true })
        await savedLogin.click()
        await logout.waitFor()
        assert.equal(loginCount, 4)
        await logout.click()
        await shortcut.waitFor()
        await login.getByRole('button', { name: '현장점검자 바로 로그인 삭제' }).click()
        await page.evaluate(() => { navigator.credentials.get = async () => null })
        await savedLogin.click()
        await login.getByText(/저장된 계정을 찾지 못했습니다/).waitFor()
        assert.equal(loginCount, 4)
        assert.equal(await shortcut.count(), 0)
      }
      if (role === 'VIEWER') {
        // Browsers without PasswordCredential still support form autofill.
        await login.getByRole('button', { name: '닫기' }).click()
        await page.evaluate(() => { window.PasswordCredential = undefined })
        await page.locator('main').getByRole('button', { name: '로그인' }).click()
        await login.getByText(/자동완성|브라우저에 저장한 계정/).waitFor()
        await login.evaluate(el => {
          el.querySelector('input[type=email]').value = 'user@fixture.local'
          el.querySelector('input[type=password]').value = 'fake-password'
        })
        await login.getByRole('button', { name: '로그인', exact: true }).click()
        await page.getByRole('button', { name: '로그아웃', exact: true }).waitFor()
        assert.equal(loginCount, 1)
        assert.equal(await page.evaluate(() => localStorage.getItem('dongyang_quick_login')), null)
      }
      assert.deepEqual(protectedRequests, [])
      assert.deepEqual(errors, [])
      assert.deepEqual(writes, [])
      console.log('PASS ' + role + ' · scoped queues, details, responsive layout, GET only')
      await context.close()
    }
  } finally {
    await browser.close()
  }
}
run().catch(error => { console.error(error); process.exitCode = 1 })
