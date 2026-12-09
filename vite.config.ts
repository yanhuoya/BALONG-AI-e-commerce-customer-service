import { defineConfig } from 'vitest/config'
import vue from '@vitejs/plugin-vue'
import { fileURLToPath, URL } from 'node:url'
import { readFileSync } from 'node:fs'
import type { Plugin } from 'vite'
import { currentDesktopAssembleDuct } from './scripts/desktopBuildChannel'

const { version } = JSON.parse(
  readFileSync(new URL('./package.json', import.meta.url), 'utf8'),
) as { version: string }

/**
 * `define` 只替换 esbuild 处理的 .ts/.js 模块，单文件组件由 @vitejs/plugin-vue 编译，
 * 源码 dev（`npm run electron:dev`）下不会命中该替换，工作台与配置中心左下的版本标签因此取不到值。
 * 在模块转换前补一次同值替换，让源码运行与打包产物显示同一个 package.json 版本。
 */
function injectAppVersion(): Plugin {
  const literal = JSON.stringify(version)
  return {
    name: 'balong-app-version',
    enforce: 'pre',
    transform(code, id) {
      if (!/[\\/]src[\\/]/.test(id) || !code.includes('__APP_VERSION__')) return undefined
      return { code: code.replaceAll('__APP_VERSION__', literal), map: null }
    },
  }
}

export default defineConfig({
  base: './',
  publicDir: 'src/UI/public',
  plugins: [injectAppVersion(), vue()],
  define: {
    __APP_VERSION__: JSON.stringify(version),
    ...(!process.env.VITEST && {
      'import.meta.env.VITE_TEST_BUILD': JSON.stringify(
        currentDesktopAssembleDuct() === 'test' ? '1' : '0',
      ),
    }),
  },
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: { host: '127.0.0.1', port: 5173, strictPort: true },
  build: { outDir: '.local/build/dist', assetsDir: 'assets' },
  test: {
    environment: 'jsdom',
    ...(process.env.BALONG_CI_VITEST_REPORT
      ? {
          reporters: ['default', 'json'],
          outputFile: { json: process.env.BALONG_CI_VITEST_REPORT },
        }
      : {}),
    // SQLite checkpoints and native image work share CPU and disk on hosted Windows runners.
    ...(process.env.GITHUB_ACTIONS === 'true' && process.platform === 'win32'
      ? { testTimeout: 30_000 }
      : {}),
    coverage: { reportsDirectory: '.local/artifacts/coverage' },
    include: ['tests/**/*.test.ts'],
    restoreMocks: true,
    maxWorkers: 2,
    minWorkers: 1,
  },
})
