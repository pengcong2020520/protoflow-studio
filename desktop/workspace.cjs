// Per-project checkpoints are independent of the window's random loopback port.
// Only the trusted main frame can request a checkpoint. No caller-supplied paths.
const fs = require('node:fs')
const { join, dirname } = require('node:path')
const { createHash, randomUUID } = require('node:crypto')
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/
const hash = (data) => createHash('sha256').update(data).digest('hex')

function atomic(file, data) {
  const temp = file + '.' + randomUUID()
  fs.mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
  try {
    fs.writeFileSync(temp, data, { mode: 0o600, flag: 'wx', flush: true })
    fs.renameSync(temp, file)
  } finally {
    fs.rmSync(temp, { force: true })
  }
}

function workspace(root, unavailable = new Set()) {
  const base = join(root, 'projects')
  const index = join(root, '.local', 'desktop-index.json')
  const known = new Map()
  const owners = new Map()
  const keys = new Map()
  const protectedKeys = new Set(unavailable)
  let loaded = false
  function validOwner(key, project) {
    return key === 'habit'
      ? project?.id === key && !project.live
      : project?.live === true && /^live[0-9]+$/.test(project.id) && project.source === key
  }
  function projectFile(id) {
    if (typeof id !== 'string' || (!uuid.test(id) && id !== 'habit')) throw Error('项目编号无效')
    return join(base, id, 'studio.json')
  }
  function read(file, key) {
    for (const suffix of ['', '.previous']) {
      if (!fs.existsSync(file + suffix)) continue
      try {
        const raw = fs.readFileSync(file + suffix, 'utf8')
        const { version, checksum, data } = JSON.parse(raw)
        if (version !== 1 || typeof data !== 'string' || hash(data) !== checksum) continue
        const value = JSON.parse(data)
        if (key && (value.key !== key || !validOwner(key, value.project) || !value.state?.steps?.style))
          continue
        known.set(file, { checksum, backup: !!suffix })
        return { data, value, backup: !!suffix }
      } catch {}
    }
    return null
  }
  function protect(key) {
    if (protectedKeys.has(key)) return
    protectedKeys.add(key)
    // Keep the original and previous generation untouched. Never guess the owner.
    const file = projectFile(key)
    for (const suffix of ['', '.previous']) {
      const source = file + suffix
      try {
        if (fs.existsSync(source) && !fs.existsSync(source + '.conflict'))
          atomic(source + '.conflict', fs.readFileSync(source))
      } catch {
        // A full or read-only disk must not make other projects inaccessible.
      }
    }
  }
  function write(file, data) {
    const checksum = hash(data)
    const previous = known.get(file)
    if (previous?.checksum === checksum && !previous.backup) return
    if (previous && !previous.backup) {
      const current = fs.readFileSync(file, 'utf8')
      const envelope = JSON.parse(current)
      if (hash(envelope.data) !== previous.checksum) throw Error('本地项目已在别处改变，请重新打开')
      atomic(file + '.previous', current)
    }
    atomic(file, JSON.stringify({ version: 1, checksum, data }))
    known.set(file, { checksum, backup: false })
  }
  return {
    load() {
      const entries = []
      const unfinished = []
      const legacy = []
      const warnings = []
      const view = read(index)
      if (view?.backup || (!view && fs.existsSync(index))) warnings.push('工作区')
      if (fs.existsSync(base))
        for (const entry of fs.readdirSync(base, { withFileTypes: true })) {
          const key = entry.name
          if (!entry.isDirectory() || (!uuid.test(key) && key !== 'habit')) continue
          const file = projectFile(key)
          const item = read(file, key)
          if (item) {
            const id = item.value.project.id
            const other = keys.get(id)
            if (other && other !== key) {
              protect(other)
              protect(key)
            } else {
              keys.set(id, key)
              owners.set(key, id)
            }
            entries.push(item)
          } else if (fs.existsSync(file) || fs.existsSync(file + '.previous')) protect(key)
          if (item?.backup || (!item && fs.existsSync(file))) warnings.push(key)
          // A workflow can finish between two renderer polls, or belong to an
          // older build which only persisted the model's rounds. Never infer
          // which design a user selected from an unlabelled candidate list.
          const pending = item?.value.state.pending
          const source = join(base, key, 'project.json')
          if ((item && !pending) || !fs.existsSync(source)) continue
          try {
            const p = JSON.parse(fs.readFileSync(source, 'utf8'))
            if (p.id !== key || !Array.isArray(p.rounds)) continue
            if (pending) {
              const last = p.job?.roundId ? p.rounds.find((r) => r.id === p.job.roundId) : p.rounds.at(-1)
              if (p.job?.id === pending.job && p.job.status === 'waiting' && last?.complete)
                unfinished.push({ key, round: last })
            } else if (!fs.existsSync(file)) {
              const rounds = p.rounds.filter(
                (r) =>
                  r.complete &&
                  r.cards?.length === 3 &&
                  r.visuals &&
                  !r.parent &&
                  !r.nodeId &&
                  (r.visualMode === 'compare' || r === p.rounds[0]),
              )
              if (rounds.length)
                legacy.push({ key, title: p.name, brief: p.messages[0]?.text, brand: p.brand, rounds })
            }
          } catch {
            warnings.push(key)
          }
        }
      loaded = true
      return {
        entries: entries.filter(({ value }) => !protectedKeys.has(value.key)).map(({ data }) => data),
        view: view?.data,
        warnings,
        legacy: legacy.filter(({ key }) => !protectedKeys.has(key)),
        unfinished: unfinished.filter(({ key }) => !protectedKeys.has(key)),
        isolated: [...protectedKeys],
      }
    },
    save({ entries, view }) {
      if (!loaded) this.load()
      JSON.parse(view)
      // Validate the complete batch before rotating even one checkpoint.
      const ids = new Set()
      const folders = new Set()
      const writes = entries.map((data) => {
        const { key, project, state } = JSON.parse(data)
        const file = projectFile(key)
        if (!state?.steps?.style || !validOwner(key, project) || protectedKeys.has(key))
          throw Error('未保存无效项目')
        if (
          ids.has(project.id) ||
          folders.has(key) ||
          (owners.has(key) && owners.get(key) !== project.id) ||
          (keys.has(project.id) && keys.get(project.id) !== key) ||
          (!known.has(file) && (fs.existsSync(file) || fs.existsSync(file + '.previous')))
        )
          throw Error('存档与项目不匹配，请先恢复备份')
        ids.add(project.id)
        folders.add(key)
        return { key, id: project.id, file, data }
      })
      for (const { key, id, file, data } of writes) {
        write(file, data)
        owners.set(key, id)
        keys.set(id, key)
      }
      write(index, view)
    },
  }
}
module.exports = { workspace }
