// SEC-01. Run after building the release candidate. Report categories only, never matched values.
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PLANTS } from '../src/data/plants.js'
import { INVERTER_LOG_SAMPLE } from '../src/data/market.js'
import { AGRI_ADMIN_DATA } from '../src/data/compliance.js'

const dist = fileURLToPath(new URL('../dist/', import.meta.url))
const files = await readdir(dist, { recursive: true, withFileTypes: true })
const assets = files.filter(entry => entry.isFile())
for (const file of ['index.html', 'manifest.json', 'logo.png']) {
  if (!assets.some(entry => join(entry.parentPath, entry.name) === join(dist, file))) {
    throw new Error('배포 필수 파일 누락 ' + file)
  }
}
if (!assets.some(entry => entry.name.endsWith('.js'))) throw new Error('배포 JavaScript가 없습니다.')

const failures = new Map()
function record(category) {
  failures.set(category, (failures.get(category) || 0) + 1)
}

const plantNames = Object.values(PLANTS).map(plant => plant.name)
const samplePermits = Object.values(AGRI_ADMIN_DATA.sites).map(site => site.permitNo).filter(Boolean)
const sampleTimes = INVERTER_LOG_SAMPLE.map(row => row.time)
const checks = [
  ['샘플 발전소', text => plantNames.some(name => text.includes(name))],
  ['샘플 영농이행 자료', text => samplePermits.some(number => text.includes(number))],
  ['샘플 인버터 이력', text => sampleTimes.some(time => text.includes(time))],
  ['시연 자료 참조', text => /demo\/farming\/|samples\/tractor-field\.webm|데모 역할 선택|샘플 시연|시연 역할/.test(text)],
  ['개발 서버 주소', text => /https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?(?:[/"'\s]|$)/i.test(text)],
  ['테스트 계정 또는 토큰', text => /fixture-token|camera-fixture|@fixture\.local|fake-password|fake-secret/i.test(text)],
  ['인증 자료 패턴', text => /-----BEGIN [A-Z ]*PRIVATE KEY-----|eyJ[\w-]{12,}\.[\w-]{10,}\.[\w-]{10,}/.test(text)],
]

for (const entry of assets) {
  const file = join(entry.parentPath, entry.name)
  if (/(?:^|[\\/])(?:demo|samples)[\\/]/i.test(file)) record('시연 정적 파일')
  if (/^\.env(?:\.|$)|\.(?:pem|key|p12|pfx|dump|sql)$/i.test(entry.name)) record('환경 또는 인증 파일')
  if (!/\.(?:[cm]?js|map|json|html|css|txt|svg|webmanifest)$/i.test(entry.name)) continue
  const text = await readFile(file, 'utf8')
  for (const [category, matches] of checks) {
    if (matches(text)) record(category)
  }
}

console.log('SEC-01 검사 파일 수', assets.length)
for (const [category, count] of failures) console.error('FAIL', category, count)
if (failures.size) process.exitCode = 1
else console.log('PASS SEC-01 지정 패턴')
