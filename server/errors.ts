// Only messages constructed by this application may leave a failure boundary.
// Never stringify JSON parser diagnostics, subprocess errors or provider replies.
export type FailureCode =
  'INPUT' | 'MODEL_JSON' | 'MODEL_SCHEMA' | 'RATE_LIMIT' | 'PROVIDER' | 'CHECK' | 'INTERRUPTED' | 'INTERNAL'
export class PublicFailure extends Error {
  constructor(
    readonly code: FailureCode,
    message: string,
  ) {
    super(message)
  }
}
export function providerFailure(message: string) {
  return new PublicFailure(message.includes('429') ? 'RATE_LIMIT' : 'PROVIDER', message)
}
export function adapterFailure(error: unknown) {
  if (error instanceof PublicFailure) return error
  if (error instanceof Error && error.name === 'AbortError')
    return Object.assign(new PublicFailure('INTERRUPTED', '已停止生成'), { name: 'AbortError' })
  if (error instanceof Error && /\b429\b|rate.limit|quota/i.test(error.message))
    return providerFailure('429 引擎额度不足或请求过快')
  return providerFailure('引擎未完成请求，请检查连接后重试')
}
export function publicFailure(err: unknown) {
  if (err instanceof PublicFailure) return err
  if (err instanceof SyntaxError) return new PublicFailure('INPUT', '请求格式无效')
  if (err instanceof Error && 'type' in err && err.type === 'entity.too.large')
    return new PublicFailure('INPUT', '请求过大，请减少文字或参考图')
  return new PublicFailure('INTERNAL', '操作未完成，请检查输入后重试')
}
