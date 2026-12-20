import type { HarnessAdapter } from './types'
export const mock: HarnessAdapter = {
  id: 'mock',
  async doctor() {
    return { available: true, authenticated: true, detail: '离线示例 · 固定数据' }
  },
  async run(req) {
    if (req.schema === 'probe') return { status: 'ready' }
    return fixture(req)
  },
}
import { examples } from '../../shared/example'
function fixture(req: import('./types').Request) {
  const data = JSON.parse(req.prompt.split('素材 JSON\n')[1])
  if (req.schema === 'intake-context')
    return {
      summary: '已记录补充内容。离线示例使用固定页面，切换到在线引擎可按要求生成。',
      suggestedRules: [],
      targetNodeId: '',
    }
  if (req.schema === 'recipes')
    return {
      recipes: examples.map(({ variantKey, title, recipe, designRationale }) => ({
        variantKey,
        title,
        recipe: { ...recipe, infoDimension: recipe.infoDimension + data.excludedRecipes.length },
        designRationale,
      })),
    }
  if (req.schema === 'variant')
    return { ...examples.find((c) => c.variantKey === data.plan.variantKey), ...data.plan }
  throw Error('未知测试任务')
}
