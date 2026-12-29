import { readFileSync } from 'node:fs'
import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

// GitHub Pages 프로젝트 사이트로 배포할 경우 base 를 '/dongyang-solar-react/' 로 바꾸세요.
export default defineConfig(({ command, mode }) => {
  const release = command === 'build' && mode !== 'demo'
  // 백엔드(FastAPI Smartfarm Platform) 주소. .env* 의 VITE_API_TARGET 으로 덮어쓸 수 있습니다.
  // 예) 로컬 백엔드로 붙일 때:  VITE_API_TARGET=http://localhost:8000
  const env = loadEnv(mode, process.cwd(), '')
  const apiTarget = env.VITE_API_TARGET || 'http://121.78.116.151'

  return {
    plugins: [react()],
    define: { 'import.meta.env.DEMO_ENABLED': JSON.stringify(!release) },
    build: {
      outDir: mode === 'demo' ? 'dist-demo' : 'dist',
      copyPublicDir: !release,
      rollupOptions: {
        plugins: release ? [{
          name: 'release-public-files',
          buildStart() {
            for (const fileName of ['manifest.json', 'logo.png']) {
              this.emitFile({ type: 'asset', fileName, source: readFileSync(new URL('./public/' + fileName, import.meta.url)) })
            }
          },
        }] : [],
      },
    },
    base: './',
    server: {
      port: 5173,
      host: true,
      // 프론트의 '/api/*' 호출을 백엔드로 프록시. 같은 오리진으로 나가므로
      // 개발 중 CORS 문제를 피할 수 있습니다. (이 API 는 CORS 헤더를 주지 않음)
      proxy: {
        // 저장된 평가 증빙은 운영 API에서 조회한다. 로컬 추론 서버와 분리한다.
        '/api/v1/vision/analyses': {
          target: apiTarget,
          changeOrigin: true,
        },
        '/api/v1/vision': {
          // 기본은 동일 백엔드. 로컬 추론 서버는 환경변수로 명시해 사용한다.
          target: env.VITE_VISION_API_TARGET || apiTarget,
          changeOrigin: true,
          timeout: 200000,
          proxyTimeout: 200000,
        },
        '/api': {
          target: apiTarget,
          changeOrigin: true,
        },
      },
    },
  }
})
