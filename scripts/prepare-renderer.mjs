// Stage only Playwright's pinned, profile-free rendering component. Keep the
// macOS binaries side by side and choose the native one at runtime.
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'

const require = createRequire(import.meta.url)
const cli = join(dirname(require.resolve('playwright/package.json')), 'cli.js')
const stage = resolve('.local/renderers')
const targets = {
  darwin: { arm64: 'mac14-arm64', x64: 'mac14' },
  win32: { x64: 'win64' },
}[process.platform]
if (!targets) throw Error('请在 macOS 或 Windows 上制作对应客户端')
rmSync(stage, { force: true, recursive: true })
for (const [arch, platform] of Object.entries(targets)) {
  const env = {
    ...process.env,
    PLAYWRIGHT_BROWSERS_PATH: resolve('.local/renderer-cache', platform),
    PLAYWRIGHT_HOST_PLATFORM_OVERRIDE: platform,
    PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS: '1',
  }
  execFileSync(process.execPath, [cli, 'install', '--only-shell', 'chromium'], { env, stdio: 'inherit' })
  const file = execFileSync(
    process.execPath,
    [
      '-e',
      "process.stdout.write(require('playwright-core/lib/coreBundle').registry.registry.findExecutable('chromium-headless-shell').executablePath())",
    ],
    { env, encoding: 'utf8' },
  ).trim()
  if (!existsSync(file)) throw Error('缺少专用截图组件 ' + platform)
  cpSync(dirname(file), join(stage, arch), { recursive: true })
}
