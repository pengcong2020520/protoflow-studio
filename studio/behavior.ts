import type { Output } from '../shared/contracts'
import { fitDetails } from './detail'
import { optionFrame, optionOutline } from './selection'
import { tracksFor } from './track'
import { refineContrast } from '../shared/contrast'

export type Behavior = Output<'interactions'>
export type EventRule = Behavior['events'][number]
const indexes = new WeakMap<
  HTMLElement,
  {
    texts: Map<string, Text>
    parts: Map<string, HTMLElement>
    layers: Map<string, string[]>
    tracks: ReturnType<typeof tracksFor>
  }
>()

// A named panel may start collapsed. Only a standalone graphic may also
// opt back into visibility/opacity. Never change an ancestor's styles.
function layerMask(el: HTMLElement) {
  if (!el.hasAttribute('data-part') || el.closest('svg')) return
  const hidden: string[] = []
  if (el.style.display === 'none') hidden.push('display')
  if (
    el.matches('button') ||
    el.textContent?.trim() ||
    (el.childElementCount && !el.querySelector(':scope > svg[role="img"]:only-child'))
  )
    return hidden.length ? hidden : undefined
  if (['hidden', 'collapse'].includes(el.style.visibility)) hidden.push('visibility')
  if (parseFloat(el.style.opacity) === 0) hidden.push('opacity')
  return hidden
}

function expandPanel(style: CSSStyleDeclaration) {
  // A collapsed panel has no computed layout. Use its explicit container
  // properties, never child properties like flex:1 or grid-column.
  if (style.gridTemplateColumns || style.gridTemplateRows || style.gridAutoFlow) style.display = 'grid'
  else if (style.flexDirection || style.flexWrap || style.alignItems || style.justifyContent)
    style.display = 'flex'
  else style.removeProperty('display')
}

// Map inert text nodes and graphic layers. Both the planner
// and player use this walk on the rendered, final (post-review) document.
export function slots(body: HTMLElement, prefix: string) {
  // Keep the original positions when an action clears text in an earlier field.
  const cached = indexes.get(body)
  if (cached) return cached
  const texts = new Map<string, Text>()
  const parts = new Map<string, HTMLElement>()
  const it = body.ownerDocument.createTreeWalker(body, 4)
  while (it.nextNode()) {
    const n = it.currentNode as Text
    if (n.data.trim() && !n.parentElement?.closest('svg,style,script'))
      texts.set(prefix + 't' + (texts.size + 1), n)
  }
  // Some repeated illustrations only mark one of several instances. Expose
  // unlabeled, text-free gradient layers too, with no business-specific selectors.
  for (const el of body.querySelectorAll<HTMLElement>('[data-part],[style]')) {
    if (
      el.hasAttribute('data-part') ||
      (!el.textContent?.trim() && el.style.backgroundImage.includes('gradient('))
    )
      parts.set(prefix + 's' + (parts.size + 1), el)
  }
  const layers = new Map<string, string[]>()
  for (const [id, el] of parts) {
    const mask = layerMask(el)
    if (mask) layers.set(id, mask)
  }
  const index = { texts, parts, layers, tracks: tracksFor(parts) }
  indexes.set(body, index)
  return index
}

export function buttonKey(page: number, index: number) {
  return 'p' + (page + 1) + 'b' + (index + 1)
}

// One formula for the bar and its numeric label, even if a denominator changes.
export function progressRatio(value: string) {
  const [part, total = '1', extra] = value.split('/')
  const fraction = Number(part) / Number(total)
  if (
    !part.trim() ||
    !(Number(total) > 0) ||
    !Number.isFinite(Number(total)) ||
    extra !== undefined ||
    !Number.isFinite(fraction)
  )
    throw Error('无效进度')
  return Math.max(0, Math.min(1, fraction))
}

const comparison = /^(.+?)(!=|==|=)(.*)$/

type Entries = [string, string][]
export type SessionState = { values: Entries; history: Entries[] }

// The only expression is a key lookup, optionally scoped by another key.
// Values (including user input) are never evaluated or reparsed as templates.
export function session(plan: Behavior, saved?: SessionState) {
  function restore(rows: Entries) {
    if (
      !Array.isArray(rows) ||
      rows.length > 1024 ||
      rows.some(
        (row) =>
          !Array.isArray(row) ||
          row.length !== 2 ||
          row.some((x) => typeof x !== 'string' || x.length > 1200),
      )
    )
      throw Error('演示记录无效')
    const data = new Map(rows)
    if (data.size !== rows.length || plan.initial.some((x) => !data.has(x.key))) throw Error('演示记录不完整')
    return data
  }
  let values = saved ? restore(saved.values) : new Map(plan.initial.map((x) => [x.key, x.value]))
  const history: Map<string, string>[] = saved ? saved.history.slice(-60).map(restore) : []
  const snapshot = (): SessionState => ({ values: [...values], history: history.map((state) => [...state]) })
  const events = new Map(plan.events.map((e) => [e.button, e]))
  const format = (s: string, state = values) => {
    const stack = ['']
    for (const c of s) {
      if (c === '{') stack.push('')
      else if (c === '}') {
        const key = stack.pop()
        if (!key || !stack.length) throw Error('变量格式不正确 ' + s)
        const v = state.get(key)
        if (v === undefined) throw Error('变量未初始化 ' + key)
        stack[stack.length - 1] += v
      } else stack[stack.length - 1] += c
      if (stack.at(-1)!.length > 1200 || stack.length > 6) throw Error('联动值太长')
    }
    if (stack.length !== 1) throw Error('变量未闭合 ' + s)
    return stack[0]
  }
  const matches = (s: string, state = values) => {
    const m = comparison.exec(s)
    if (!m) return ['1', 'true'].includes(format(s, state))
    const key = format(m[1].trim(), state)
    const actual = state.has(key) ? state.get(key) : key
    return (actual === format(m[3].trim(), state)) !== (m[2] === '!=')
  }
  const editKey = (rule: EventRule) => (rule.edit ? format(rule.edit) : '')
  function fire(rule: EventRule, input?: string) {
    const next = new Map(values)
    if (rule.edit) {
      if (input === undefined) throw Error('请输入内容')
      const key = editKey(rule)
      if (!key || (!next.has(key) && next.size >= 1024)) throw Error('状态键无效')
      next.set(key, input.slice(0, 120))
    }
    let previous = false
    for (const step of rule.steps) {
      if (step.when && !matches(step.when, next)) continue
      if (step.op === 'undo') {
        if (history.length) {
          next.clear()
          for (const [k, v] of history.at(-1)!) next.set(k, v)
          previous = true
        }
        continue
      }
      const key = format(step.key, next),
        value = format(step.value, next)
      if (!key || key.length > 128 || (!next.has(key) && next.size >= 1024)) throw Error('状态键无效')
      const was = next.get(key) ?? ''
      if (step.op === 'add') {
        const sum = Number(was) + Number(value)
        if (!Number.isFinite(sum)) throw Error('数值无效 ' + key)
        next.set(key, String(Number(sum.toFixed(5))))
      } else if (step.op === 'cycle') {
        const options = value.split('|')
        next.set(key, options[(options.indexOf(was) + 1) % options.length])
      } else next.set(key, value)
    }
    const message = format(rule.feedback, next)
    if (previous) history.pop()
    else if ([...next].some(([k, v]) => values.get(k) !== v)) {
      history.push(values)
      if (history.length > 60) history.shift()
    }
    values = next
    return message
  }
  return {
    events,
    fire,
    format,
    matches,
    snapshot,
    read: (rule: EventRule) => values.get(editKey(rule)) ?? '',
  }
}

type Runtime = ReturnType<typeof session>

// A row can hold unrelated switches, and options can be inside separate
// wrappers. First identify the shared state key. Repeated sets of the same
// options (for example a list and a toolbar) keep their own appearance.
function optionStyles(
  plan: Behavior,
  controls: Map<string, HTMLElement>,
  remember: (el: HTMLElement) => void,
) {
  const initial = session(plan)
  const rules = plan.bindings.filter((r) => r.property === 'active' && controls.has(r.target))
  const byTarget = Map.groupBy(rules, (r) => r.target)
  const options = rules.flatMap((r) => {
    // A collapsed panel can guard all its choices with the same condition.
    // Do not evaluate a guarded template early or combine alternate bindings.
    if (byTarget.get(r.target)!.length !== 1 || (r.when && /[{}]/.test(r.value))) return []
    const el = controls.get(r.target)
    const test = comparison.exec(r.value)
    if (!el || !test || test[2] === '!=') return []
    const key = JSON.stringify([test[1].trim(), r.when?.trim() || ''])
    return [{ el, key, value: test[3].trim(), selected: initial.matches(r.value) }]
  })
  const unique = (rows: typeof options) => new Set(rows.map((r) => r.value)).size === rows.length
  const groups = [...Map.groupBy(options, (r) => r.key).values()].flatMap((rows) =>
    unique(rows) ? [rows] : [...Map.groupBy(rows, (r) => r.el.parentElement).values()].filter(unique),
  )
  const treatments = new Map<HTMLElement, (on: boolean) => void>()
  const labels = new Set<HTMLElement>()
  const frames: (() => void)[] = []
  for (const group of groups) {
    const selected = group.filter((o) => o.selected)
    const normal = group.find((o) => !o.selected)
    if (selected.length !== 1 || !normal) continue
    const props = [
      'color',
      'fontWeight',
      'fontSize',
      'backgroundColor',
      'borderTopStyle',
      'borderRightStyle',
      'borderBottomStyle',
      'borderLeftStyle',
      'borderTopWidth',
      'borderRightWidth',
      'borderBottomWidth',
      'borderLeftWidth',
      'borderTopColor',
      'borderRightColor',
      'borderBottomColor',
      'borderLeftColor',
      'boxShadow',
    ] as const
    // Match text runs by reading order, not the wrapper tag. An extra div
    // or an inherited color must not leave the old number highlighted.
    const tree = (el: HTMLElement) => [
      el,
      ...[...el.querySelectorAll<HTMLElement>('*')].filter(
        (node) =>
          !node.closest('svg') &&
          [...node.childNodes].some((child) => child.nodeType === 3 && child.textContent?.trim()),
      ),
    ]
    const rows = group.map((r) => ({ ...r, nodes: tree(r.el) }))
    const before = rows.find((r) => !r.selected)!.nodes
    const after = rows.find((r) => r.selected)!.nodes
    const changes = before.flatMap((node, i) => {
      if (i && rows.some((r) => r.nodes.length !== before.length)) return []
      return props.flatMap((prop) => {
        // A label can carry its own fill and rule. Transfer explicit edge
        // style, width and color together, including the absence of an edge.
        // Computed defaults would draw borders where the designer used none.
        const inherited = i && (prop === 'color' || prop === 'fontWeight')
        const read = (el: HTMLElement) => el.style[prop] || (inherited ? getComputedStyle(el)[prop] : '')
        const a = read(node),
          b = read(after[i])
        // Only a small, repeated label emphasis can follow selection.
        // Different-length titles may have their own fitted sizes.
        if (prop === 'fontSize') {
          const rise = parseFloat(b) - parseFloat(a)
          if (!i || rows.length < 3 || !a.endsWith('px') || !b.endsWith('px') || !(rise > 0 && rise <= 2))
            return []
        }
        // Different colors across unselected options describe content, not
        // a shared active treatment. Never transfer illustration or swatch paint.
        if (a === b || rows.some((r) => !r.selected && read(r.nodes[i]) !== a)) return []
        return [{ i, prop, a, b }]
      })
    })
    const outline = optionOutline(group, remember)
    if (outline) frames.push(outline)
    const frame = optionFrame(group, remember)
    if (frame) {
      frames.push(frame.render)
      for (const box of frame.boxes) labels.add(box)
    }
    if (!changes.length && !frame && !outline) continue
    for (const { el, nodes, selected } of rows) {
      for (const node of nodes) {
        if (
          node.textContent?.trim() &&
          (!node.style.backgroundImage || node.style.backgroundImage === 'none') &&
          !node.querySelector(':scope > svg[role="img"]')
        )
          labels.add(node)
      }
      treatments.set(el, (on) => {
        if (on === selected) return
        for (const { i, prop, a, b } of changes) {
          remember(nodes[i])
          nodes[i].style[prop] = on ? b : a
        }
      })
    }
  }
  return { treatments, labels, frames }
}

export function bindPage(
  body: HTMLElement,
  page: number,
  actionIds: string[],
  plan: Behavior,
  runtime: Runtime,
) {
  const prefix = 'p' + (page + 1)
  const { texts, parts, layers, tracks } = slots(body, prefix)
  const controls = new Map<string, HTMLElement>()
  for (const b of body.querySelectorAll<HTMLElement>('button[data-action]')) {
    const i = actionIds.indexOf(b.dataset.action!)
    if (i >= 0) controls.set(buttonKey(page, i), b)
  }
  const original = new Map([...texts].map(([key, t]) => [key, t.data]))
  const styles = new Map<HTMLElement, string>()
  const rules = plan.bindings.filter(
    (r) => r.target.startsWith(prefix) && /[tsb]/.test(r.target[prefix.length]),
  )
  const changed = new Set<HTMLElement>()
  const remember = (el: HTMLElement) => {
    if (!styles.has(el)) styles.set(el, el.style.cssText)
    changed.add(el)
  }
  const options = optionStyles(plan, controls, remember)
  const paths = new Set(rules.flatMap((r) => (r.property === 'pathPoint' ? [r.target] : [])))
  return () => {
    for (const [key, t] of texts) t.data = original.get(key)!
    for (const el of changed) {
      el.style.cssText = styles.get(el)!
      el.removeAttribute('aria-pressed')
      if (el.tagName === 'BUTTON') (el as HTMLButtonElement).disabled = false
    }
    const { format, matches } = runtime
    for (const id of paths) tracks.get(id)?.reset()
    const visibility = new Map<HTMLElement, { mask?: string[]; show: boolean }>()
    let checkInk = false
    for (const r of rules) {
      if (r.when && !matches(r.when)) continue
      if (r.property === 'pathPoint') {
        const track = tracks.get(r.target)
        if (!track) throw Error('找不到图形路径 ' + r.target)
        track.select(format(r.value))
        continue
      }
      const t = texts.get(r.target)
      if (r.property === 'fraction' && t) {
        t.data = Math.round(progressRatio(format(r.value)) * 100) + '%'
        continue
      }
      if (r.property === 'text') {
        if (!t) throw Error('缺少文字 ' + r.target)
        t.data = format(r.value)
        continue
      }
      const el = controls.get(r.target) || parts.get(r.target) || t?.parentElement
      if (!el) throw Error('缺少控件 ' + r.target)
      remember(el)
      if (r.property === 'active') {
        const on = matches(r.value)
        el.setAttribute('aria-pressed', String(on))
        const apply = options.treatments.get(el)
        if (apply) {
          apply(on)
          continue
        }
        // A brand accent can itself be nearly white. Keep the approved
        // paint pair and currentColor icons, adding only a reversible mark.
        if (on) {
          const shadow = el.style.boxShadow
          el.style.boxShadow =
            'inset 0 -3px currentColor' + (shadow && shadow !== 'none' ? ', ' + shadow : '')
        }
      } else if (r.property === 'disabled') {
        const disabled = matches(r.value)
        ;(el as HTMLButtonElement).disabled = disabled
        if (disabled) el.style.cursor = 'default'
      } else if (r.property === 'visible') {
        const mask =
          controls.has(r.target) && el.style.display === 'none' ? ['display'] : layers.get(r.target)
        visibility.set(el, { mask, show: matches(r.value) })
      } else if (r.property === 'tint') {
        const c = format(r.value)
        if (!c) continue
        if (!/^#[a-f\d]{6}$/i.test(c)) throw Error('无效色值 ' + r.target)
        // A data-part alias can point to the option itself, not a swatch.
        // Let the group own its approved label paint regardless of rule order.
        if (options.labels.has(el)) continue
        // A text-only status is an ink change. A container or illustration
        // keeps its lettering and changes the underlying surface instead.
        if (
          el.querySelector(':scope > svg[role="img"]') ||
          el.matches('i[data-icon]') ||
          (!el.textContent?.trim() && el.querySelector(':scope > i[data-icon]:only-child'))
        ) {
          // An illustration's currentColor belongs to its painted object,
          // not to the rectangular background of the component.
          el.style.color = c
        } else if (el.textContent?.trim() && !Array.from(el.children).some((e) => e.textContent?.trim())) {
          el.style.color = c
          checkInk = true
        } else if (!el.style.backgroundImage.includes('gradient(')) {
          el.style.backgroundColor = c
          if (el.textContent?.trim()) checkInk = true
        } else {
          // Preserve the artwork's original geometry, light and shade.
          const gradient = el.style.backgroundImage
          const stops = [...gradient.matchAll(/rgb\((\d+), (\d+), (\d+)\)/g)]
          const lights = stops.map(
            (s) => 0.2126 * Number(s[1]) + 0.7152 * Number(s[2]) + 0.0722 * Number(s[3]),
          )
          const mean = lights.reduce((a, b) => a + b, 0) / lights.length
          let i = 0
          const result = gradient.replace(/rgb\(\d+, \d+, \d+\)/g, () => {
            const delta = lights[i++] - mean
            return (
              'color-mix(in srgb,' +
              c +
              ' ' +
              Math.max(20, 100 - Math.abs(delta) * 0.85) +
              '%,' +
              (delta < 0 ? 'black' : 'white') +
              ')'
            )
          })
          if (stops.length) el.style.backgroundImage = result
          else el.style.backgroundColor = c
        }
      } else if (r.property === 'fraction') {
        el.style.width = progressRatio(format(r.value)) * 100 + '%'
      } else if (r.property === 'scale') {
        const scale = Number(format(r.value))
        if (!Number.isFinite(scale)) throw Error('无效尺寸 ' + r.target)
        el.style.scale = Math.min(1.6, Math.max(0.35, scale)) + ' 1'
      }
    }
    // Use the last applicable rule. A transparent marker keeps its original
    // layout footprint when deselected, just as it did before the first click.
    for (const [el, { mask, show }] of visibility) {
      if (show) {
        for (const property of mask ?? []) {
          if (property === 'display') expandPanel(el.style)
          else el.style.removeProperty(property)
        }
      } else if (!mask?.length) el.style.display = 'none'
    }
    for (const render of options.frames) render()
    fitDetails(body)
    if (checkInk) refineContrast(body)
  }
}
