const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright')

const root = path.resolve(__dirname, '../dist')
const base = 'http://localhost:9022'

async function run() {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.BROWSER_EXECUTABLE })
  try {
    for (const width of [1440, 390]) {
      const page = await browser.newPage({ viewport: { width, height: 900 } })
      page.setDefaultTimeout(5000)
      const errors = []
      page.on('pageerror', e => errors.push(e.message))
      await page.route('**/*', route => {
        const url = new URL(route.request().url())
        const file = path.resolve(root, url.pathname === '/' ? 'index.html' : '.' + url.pathname)
        if (url.origin === base && file.startsWith(root + path.sep) && fs.existsSync(file)) {
          return route.fulfill({ path: file })
        }
        if (['fonts.googleapis.com', 'cdnjs.cloudflare.com'].includes(url.hostname)) return route.abort()
        errors.push(url.origin + url.pathname)
        return route.abort()
      })
      await page.goto(base)
      const dialog = page.getByRole('dialog')
      const button = name => page.getByRole('button', { name, exact: true })
      const preview = name => dialog.getByRole('button', { name, exact: true }).click()
      await preview('발전소 담당자')
      await page.getByText('발전소 담당자 샘플 화면').waitFor()
      await page.getByText(/108\.0\s*kW/).first().waitFor()
      assert.equal(await page.locator('.plant-select option').count(), 1)
      assert.equal(await page.evaluate(() => localStorage.getItem('dongyang_token')), null)
      await page.goto(base + '/#/equipment')
      await page.getByText('PV-150', { exact: true }).first().waitFor()
      await page.goto(base + '/#/farming-workspace?tab=records')
      await page.getByText('밭 정리 및 경운', { exact: true }).first().waitFor()
      await page.goto(base + '/#/farming-workspace?tab=gallery')
      await page.locator('.fw-photo-open img').first().waitFor()
      await page.waitForFunction(() => document.querySelector('.fw-photo-open img')?.naturalWidth > 0)
      assert.equal(await page.getByRole('button', { name: '사진 검토' }).count(), 0)
      await page.goto(base + '/#/farming-workspace?tab=plan')
      await page.getByText('관수 시설 점검', { exact: true }).first().waitFor()
      await button('샘플 종료').click()
      await preview('행정관리자')
      await page.getByText('행정관리자 샘플 화면').waitFor()
      await page.getByText('대기 1건', { exact: true }).first().waitFor()
      assert.equal(await page.locator('.plant-select option').count(), 3)
      await page.goto(base + '/#/oversight')
      await page.getByRole('region', { name: '발전소별 운영 상태' }).waitFor()
      await page.getByText('솔바람 발전소', { exact: true }).first().waitFor()
      await page.goto(base + '/#/farming-workspace?tab=intro')
      await page.locator('.plant-select').selectOption('preview-3')
      await page.getByText('대기 0건', { exact: true }).first().waitFor()
      await page.locator('.plant-select').selectOption('preview-1')
      await page.goto(base + '/#/farming-workspace?tab=reports')
      await button('최종 승인 대상 확인').first().click()
      await page.getByText(/1차 검토 · 승인 · 이정원/).waitFor()
      assert.equal(await button('최종 승인').count(), 0)
      assert.equal(await button('보고서 반려').count(), 0)
      await button('샘플 종료').click()
      await dialog.waitFor()
      assert.deepEqual(errors, [])
      console.log('PASS', width)
      await page.close()
    }
  } finally {
    await browser.close()
  }
}

run().catch(error => { console.error(error); process.exitCode = 1 })
