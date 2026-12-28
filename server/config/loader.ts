import { PublicFailure } from '../errors'
import { readFileSync, readdirSync, writeFileSync, mkdirSync, renameSync, existsSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import { Ajv } from 'ajv'
import { compileDesignSkill, compileUiGuidance, designSkill, uiGuidance } from './design'
import { schemas, type Schema, type Output, type AgentInfo } from '../../shared/contracts'
export const dataRoot = resolve(process.env.PROTOFLOW_DATA || '.')
export const local = resolve(dataRoot, '.local')
export function save(path: string, value: unknown) {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
  const tmp = path + '.' + randomUUID()
  writeFileSync(tmp, JSON.stringify(value, null, 2), { mode: 0o600 })
  renameSync(tmp, path)
}
export const read = <T>(path: string, initial: T): T =>
  existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : initial
export function check(value: unknown, msg: string): asserts value {
  if (!value) throw new PublicFailure('CHECK', msg)
}
const hash = (v: string) => createHash('sha256').update(v).digest('hex')
const ajv = new Ajv()
export const schemaPath = (key: Schema) => resolve('schemas', key + '.schema.json')
const validators = new Map(
  Object.keys(schemas).map((k) => {
    const key = k as Schema,
      s = read(schemaPath(key), null)
    check(JSON.stringify(s) === JSON.stringify(schemas[key]), '契约文件不同步，请运行 npm run schemas')
    return [key, ajv.compile(s!)]
  }),
)
export function validate<K extends Schema>(key: K, value: unknown): Output<K> {
  const fn = validators.get(key)!
  if (!fn(value)) throw new PublicFailure('MODEL_SCHEMA', key + ' 结构不符，请按给定格式重新生成')
  return value as Output<K>
}
const safe = (id: string) => {
  check(/^[a-z0-9-]+$/.test(id), '无效的配置名')
  return id
}
function load() {
  const extra = readFileSync('skills/' + designSkill + '/' + uiGuidance + '.md', 'utf8')
  const enhance = compileUiGuidance(extra)
  return readdirSync('agents', { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => {
      const dir = 'agents/' + safe(d.name),
        src = readFileSync(dir + '/agent.json', 'utf8'),
        def = validate('agent-definition', JSON.parse(src))
      check(def.id === d.name, '角色目录与 id 不匹配')
      const texts = def.skills.map((k) => readFileSync('skills/' + safe(k) + '/SKILL.md', 'utf8'))
      const role = readFileSync(dir + '/role.md', 'utf8')
      const parts = def.skills.map((k, i) =>
        k === designSkill ? compileDesignSkill(texts[i]) : () => texts[i],
      )
      const skillHashes = Object.fromEntries(def.skills.map((k, i) => [k, hash(texts[i])]))
      if (def.skills.includes(designSkill)) {
        parts.push(enhance)
        texts.push(extra)
        skillHashes[uiGuidance] = hash(extra)
      }
      const prompt = (schema: Schema) =>
        [
          role,
          ...parts.map((part, index) =>
            (schema === 'visual-review' || schema === 'screen-review') &&
            def.skills[index] === 'mobile-ui-html-spec'
              ? ''
              : part(schema),
          ),
        ]
          .filter(Boolean)
          .join('\n')
      const info: AgentInfo = {
        ...def,
        hash: hash(src + [role, ...texts].join('\n')),
        skillHashes,
      }
      return { info, prompt }
    })
}
let loaded = load()
export const reload = () => {
  loaded = load()
}
export const agents = () => loaded.map((a) => a.info)
export function definition(id: string) {
  const a = loaded.find((a) => a.info.id === id)
  check(a, '未知角色')
  return a
}
