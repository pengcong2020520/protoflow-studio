import type { HarnessAdapter } from './types'
export const mock: HarnessAdapter = {
  id: 'mock',
  async doctor() {
    return { available: true, authenticated: true, detail: '离线示例 · 固定数据' }
  },
  async run(req) {
    if (req.schema === 'probe') return { status: 'ready' }
    throw Error('未知测试任务')
  },
}
