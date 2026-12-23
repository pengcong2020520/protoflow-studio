import { Type as t, type Static, type TProperties } from '@sinclair/typebox'
const obj = <P extends TProperties>(fields: P) => t.Object(fields, { additionalProperties: false })
const str = t.String(),
  name = t.String({ minLength: 1 }),
  bool = t.Boolean()
const choices = <T extends string>(...x: T[]) => t.Unsafe<T>({ type: 'string', enum: x })
const triple = <T extends ReturnType<typeof t.Object>>(item: T) => t.Array(item, { minItems: 3, maxItems: 3 })
const recipe = obj({ layoutSkeleton: name, infoDimension: name, interactionModel: name })
const key = choices('A', 'B', 'C')
const plan = { variantKey: key, title: name, recipe, designRationale: name }
// These are descriptions supplied by the planner. There is no vocabulary of layouts or styles.
const direction = obj({
  layout: t.String({ minLength: 1, maxLength: 24 }),
  style: t.String({ minLength: 1, maxLength: 24 }),
  brief: name,
})
const color = t.String({ pattern: '^#[0-9A-Fa-f]{6}$' })
const visual = obj({
  name: t.String({ minLength: 1, maxLength: 14 }),
  canvas: color,
  ink: color,
  surface: color,
  primary: color,
  onPrimary: color,
  accent: color,
  display: choices('serif', 'sans', 'mono', 'rounded'),
  corners: choices('square', 'small', 'large', 'pill'),
  motif: name,
  treatment: name,
})
const action = {
  actionId: name,
  label: name,
  kind: choices('navigate', 'drawer', 'inline-state'),
  stateDesc: str,
}
const variant = obj({
  ...plan,
  htmlFragment: name,
  actions: t.Array(obj({ ...action, suggestedTargetTitle: str })),
})
const node = obj({
  id: name,
  code: name,
  laneId: name,
  level: name,
  title: name,
  parentNodeId: t.Union([name, t.Null()]),
  placement: choices('main-row', 'sub-row'),
  recipe,
  htmlFragment: name,
  actions: t.Array(obj({ ...action, targetNodeId: str, anchorYRatio: t.Number({ minimum: 0, maximum: 1 }) })),
})
const lane = obj({ id: name, code: name, order: t.Integer(), title: name, locked: bool })
const edge = obj({ id: name, fromNodeId: name, fromActionId: name, toNodeId: name, label: name, color: str })
const graph = obj({
  version: t.Integer(),
  lanes: t.Array(lane, { minItems: 1 }),
  nodes: t.Array(node, { minItems: 1 }),
  edges: t.Array(edge),
})
// A portable, bounded data contract. No selectors, executable expressions or markup.
const expression = t.String({ maxLength: 320 })
const variable = t.String({ minLength: 1, maxLength: 96 })
const step = obj({
  op: choices('set', 'add', 'cycle', 'undo'),
  key: variable,
  value: expression,
  when: t.Optional(expression),
})
const interactions = obj({
  initial: t.Array(obj({ key: variable, value: expression }), { maxItems: 600 }),
  events: t.Array(
    obj({
      button: name,
      edit: t.Optional(variable),
      feedback: expression,
      steps: t.Array(step, { maxItems: 30 }),
    }),
    { maxItems: 500 },
  ),
  bindings: t.Array(
    obj({
      target: name,
      property: choices('text', 'active', 'visible', 'tint', 'scale', 'disabled', 'fraction'),
      value: expression,
      when: t.Optional(expression),
    }),
    { maxItems: 1000 },
  ),
  tests: t.Array(
    obj({
      name,
      clicks: t.Array(name, { minItems: 1, maxItems: 24 }),
      target: name,
      contains: name,
      input: t.Optional(expression),
    }),
    { minItems: 1, maxItems: 12 },
  ),
})
const impact = obj({
  impactId: name,
  scope: choices('upstream', 'downstream', 'cross-lane'),
  affectedNodeId: name,
  laneLocked: bool,
  changeType: choices('update-edge-and-copy', 'add-node', 'archive-orphan-node', 'warning-locked-lane'),
  reason: name,
  autoSelected: bool,
  patchedNode: t.Union([node, t.Null()]),
})
export const schemas = {
  interactions,
  'interaction-review': obj({
    imageCode: t.String({ pattern: '^[0-9]{6}$' }),
    problems: t.Array(
      obj({ row: t.Integer({ minimum: 1 }), detail: t.String({ minLength: 3, maxLength: 160 }) }),
      { maxItems: 5 },
    ),
  }),
  'agent-definition': obj({ id: name, title: name, skills: t.Array(name), version: name }),
  'intake-context': obj({ summary: name, suggestedRules: t.Array(name), targetNodeId: str }),
  recipes: obj({ recipes: triple(obj(plan)) }),
  'visual-recipes': obj({ recipes: triple(obj({ ...plan, direction, visual })) }),
  'visual-review': obj({
    imageCode: t.String({ pattern: '^[0-9]{6}$' }),
    checks: t.Array(
      obj({
        pair: name,
        similarLayout: bool,
        similarStyle: bool,
        evidence: t.String({ minLength: 4, maxLength: 180 }),
      }),
      { minItems: 1, maxItems: 21 },
    ),
  }),
  'visual-replacement': obj({ direction, visual, variant }),
  variant: variant,
  'three-variants': obj({ stepId: name, excludedRecipesApplied: t.Array(str), variants: triple(variant) }),
  'panorama-graph': graph,
  'ripple-proposal': obj({
    proposalId: name,
    targetNodeId: name,
    chosenVariantKey: key,
    summary: name,
    impacts: t.Array(impact),
  }),
  'studio-preferences': obj({
    summary: name,
    choices: t.Array(obj({ page: name, index: t.Integer({ minimum: 0 }), reason: name })),
  }),
  'panorama-review': obj({
    imageCode: t.String({ pattern: '^[0-9]{6}$' }),
    changes: t.Array(
      obj({
        page: name,
        index: t.Integer({ minimum: 0 }),
        before: name,
        after: t.String({ minLength: 1, maxLength: 160 }),
        reason: t.String({ minLength: 1, maxLength: 90 }),
      }),
      { maxItems: 48 },
    ),
  }),
  probe: obj({ status: name }),
}
export type Schema = keyof typeof schemas
export type Output<K extends Schema> = Static<(typeof schemas)[K]>
export type Graph = Output<'panorama-graph'>
export type PageNode = Graph['nodes'][number]
export type Visual = Static<typeof visual>
export type Direction = Static<typeof direction>
export type Variant = Output<'variant'>
export type Impact = Output<'ripple-proposal'>['impacts'][number]
export type Adapter =
  | 'agy-cli'
  | 'pi-sdk'
  | 'codex-cli'
  | 'mock'
  | 'opencode-cli'
  | 'claude-cli'
  | 'kimi-cli'
  | 'pi-cli'
  | 'compatible'
export type Settings = {
  defaultAdapter: Adapter
  piProvider: string
  piModel: string
  agentOverrides: Record<string, Adapter>
  fallback: Adapter | ''
}
export type AgentInfo = Output<'agent-definition'> & { hash: string; skillHashes: Record<string, string> }
export type Status = { available: boolean; authenticated: boolean; detail: string }
export type Doctor = {
  agents: AgentInfo[]
  engines: Record<Adapter, Status>
  chrome: boolean
  settings: Settings
  catalog: Record<string, string[]>
  oauth: string
}
