import { initialRules } from '../shared/project'
import { check } from './config/loader'
export function readRuleFlags(input: unknown): boolean[] | undefined {
  if (input === undefined) return
  check(
    Array.isArray(input) &&
      input.length === initialRules.length &&
      input.every((v) => typeof v === 'boolean'),
    '项目规则格式无效',
  )
  return input
}
