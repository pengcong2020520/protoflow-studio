import { Parser } from 'htmlparser2'

type Bound = {
  htmlFragment: string
  actions: readonly { actionId: string; label: string }[]
}

// Collect DOM controls, not strings in comments or matching attribute names.
// Sanitized fragments have only inline CSS. The live check also inspects the
// computed visibility of each control before board and interaction acceptance.
function buttons(html: string) {
  const list: (string | null)[] = []
  const hidden: boolean[] = []
  new Parser({
    onopentag(name, attrs) {
      const concealed =
        !!hidden.at(-1) ||
        Object.hasOwn(attrs, 'hidden') ||
        /(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*(?:hidden|collapse)|opacity\s*:\s*0(?:\.0*)?)\s*(?:!important\s*)?(?:;|$)/i.test(
          attrs.style || '',
        )
      hidden.push(concealed)
      if (name === 'button') list.push(concealed ? null : attrs['data-action'] || null)
    },
    onclosetag() {
      hidden.pop()
    },
  }).end(html)
  return list
}

export function bindingIssue(page: Bound, actual = buttons(page.htmlFragment)) {
  const seen = new Set<string>()
  const actions = new Set<string>()
  for (const { actionId, label } of page.actions) {
    if (!actionId.trim() || actions.has(actionId)) return '「' + label + '」动作编号重复或无效'
    actions.add(actionId)
  }
  for (const id of actual) {
    if (!id || !actions.has(id)) return '存在未绑定动作或不可见的按钮'
    if (seen.has(id)) return '多个按钮共用同一动作，请为每个入口绑定唯一按钮'
    seen.add(id)
  }
  const missing = page.actions.find((a) => !seen.has(a.actionId))
  if (missing) return '请为「' + missing.label + '」绑定唯一且可见的按钮'
  return ''
}
