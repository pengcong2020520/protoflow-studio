import { PublicFailure } from '../errors'
import { accessSync, constants, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { basename, join } from 'node:path'
import { chromium, errors, type Page } from 'playwright'
import { childEnv } from './environment'

const binary = process.platform === 'win32' ? 'chrome-headless-shell.exe' : 'chrome-headless-shell'

export function resolveShell(resources?: string) {
  try {
    // The lockfile pins the Playwright registry. Only ask for its dedicated
    // headless shell in development. Installed builds are entirely self-contained.
    const path: string | undefined = resources
      ? join(resources, 'runtime', 'renderers', process.arch, binary)
      : createRequire(import.meta.url)('playwright-core/lib/coreBundle')
          .registry.registry.findExecutable('chromium-headless-shell')
          ?.executablePath()
    if (!path || basename(path) !== binary || !statSync(path).isFile()) return
    accessSync(path, constants.X_OK)
    return path
  } catch {
    return undefined
  }
}

const runtime = process as NodeJS.Process & { resourcesPath?: string; defaultApp?: boolean }
export const chromePath = resolveShell(
  runtime.versions.electron && !runtime.defaultApp ? runtime.resourcesPath : undefined,
)
export const missingRenderer = '专用截图组件不可用。请重新安装客户端，源码启动请运行 npm run setup:renderer。'

// A busy machine can delay even a network-disabled document. Start from a
// blank document on retry so a late load event cannot validate a stale frame.
// Repeat only the local render, never generation, a review or a user action.
export async function loadOfflineDocument(page: Page, html: string, timeout = 15000) {
  try {
    await page.setContent(html, { timeout })
  } catch (error) {
    if (!(error instanceof errors.TimeoutError)) throw error
    try {
      await page.goto('data:text/html,<!doctype html>', { timeout: 30000 })
      await page.setContent(html, { timeout: 30000 })
    } catch (retry) {
      if (!(retry instanceof errors.TimeoutError)) throw retry
      throw new PublicFailure('CHECK', '本地页面渲染连续超时，请稍后重试')
    }
  }
}

export async function launchRenderer() {
  if (!chromePath) throw new PublicFailure('CHECK', missingRenderer)
  try {
    // Playwright creates and removes its own temporary profile on each launch.
    return await chromium.launch({
      executablePath: chromePath,
      env: childEnv(),
      args: ['--force-device-scale-factor=2', '--use-mock-keychain', '--password-store=basic'],
    })
  } catch {
    throw new PublicFailure('CHECK', missingRenderer)
  }
}
