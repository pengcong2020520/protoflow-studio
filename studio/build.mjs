import { build } from 'esbuild'
import { buildInfo } from '../scripts/build-info.ts'
import { samples } from './data.mjs'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import * as icons from 'lucide'
const src = 'studio/'
const read = (s) => readFileSync(src + s, 'utf8').trim()
const desktop = process.argv.includes('--desktop')
const out = resolve(desktop ? '.local/desktop' : '.local/studio')
mkdirSync(out, { recursive: true })
const list =
  'House LayoutGrid Star Trash2 Plus Search List ChevronsUpDown ChevronUp ChevronDown ChevronRight ChevronLeft Ellipsis UserRound Settings2 Settings CircleHelp FolderClosed CornerDownLeft Clock3 ArrowUpRight ArrowRight ArrowDown ArrowUp ArrowLeft ImagePlus Image Paperclip WandSparkles Shapes Layers Layers2 Layers3 ScanLine ScanEye Smartphone Workflow CircleCheck Check CheckCheck CircleDot CircleDashed X Minus RefreshCw Shuffle SquareDashedMousePointer History RotateCcw Maximize Maximize2 Minimize2 PanelLeft PanelLeftClose PanelLeftOpen PanelRightClose LayoutDashboard PanelsTopLeft GalleryHorizontalEnd GalleryThumbnails Columns3 Grid2X2 Sparkles Route ChartNoAxesColumn RefreshCcw FileText FileImage FileCode2 FileDown View Scan Frame MousePointer2 Hand Map CloudCheck LockKeyhole LockKeyholeOpen Lock LockOpen ZoomIn ZoomOut Download FolderOpen ArrowDownToLine Play PenLine Pencil LineChart ShieldCheck BadgeCheck CircleCheckBig CircleAlert CircleUserRound Bot Palette GitBranch GitMerge ListFilter SlidersHorizontal CheckSquare Square MessageCircle MessageSquare TextQuote MessageSquareMore GalleryVerticalEnd Command BookOpen Menu UnfoldVertical Combine Cpu Eye ArrowDownUp ChevronsLeft NotebookPen GripVertical Archive Inbox Save SquarePlus Undo2 Redo2 SendHorizontal CirclePlus Bell Navigation SquareTerminal ScanSearch Expand StretchHorizontal ListTree Info SquareArrowOutUpRight Fullscreen PanelTop SlidersVertical MessageSquareText Keyboard CornerDownRight PanelTopOpen LayoutTemplate AlignLeft Flag ChartNetwork SwatchBook FolderHeart MessageCircleMore MousePointerClick Crosshair ArrowLeftRight PanelBottomOpen Crop MoveDiagonal2 AlignJustify Dot Grid3X3 PanelTopDashed BookMarked Files Copy RotateCw Orbit Waypoints Compass PlusSquare SeparatorVertical ZoomOut Cloud Radio Share2 Blend Unplug PlugZap Cable Server Monitor MonitorCheck KeyRound Cpu Box SwatchBook ScanText Type Move Save CheckCircle2 Link2 ChevronLast ChevronFirst CornerUpLeft CornerUpRight CornerLeftUp MousePointerClick Network Compass StepForward Paintbrush PenTool ArrowDownRight Wand2 PanelRight ExternalLink RotateCcw SquareMousePointer Expand CodeXml Keyboard XCircle Target Shrink'.split(
    ' ',
  )
const escapeAttr = (value) =>
  String(value).replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;')
const renderNodes = (nodes) =>
  nodes
    .map(([tag, attrs]) => {
      const serialized = Object.entries(attrs)
        .filter(([k, v]) => k !== 'key' && v !== undefined && v !== null)
        .map(([k, v]) => `${k}="${escapeAttr(v)}"`)
        .join(' ')
      return `<${tag}${serialized ? ' ' + serialized : ''}/>`
    })
    .join('')
const symbols = [...new Set(list)]
  .map((name) => {
    const icon = icons[name]
    if (!Array.isArray(icon)) {
      console.warn('unknown', name)
      return ''
    }
    return `<symbol id="i-${name}" viewBox="0 0 24 24">${renderNodes(icon)}</symbol>`
  })
  .join('')
// A release can only include the repository's built-in example, even on a
// developer machine with a populated local preview manifest.
const data = JSON.stringify({
  ...samples(),
  buildInfo: buildInfo(),
  mode: desktop ? 'desktop' : 'local',
}).replaceAll('<', '\\u003c')
const compiled = await build({
  entryPoints: ['studio/app.js'],
  target: 'es2023',
  bundle: true,
  format: 'iife',
  write: false,
  minify: true,
  legalComments: 'inline',
})
const app = compiled.outputFiles[0].text.replaceAll('</script', '<\\/script')
const player = (
  await build({
    entryPoints: ['studio/player.js'],
    target: 'es2023',
    bundle: true,
    format: 'iife',
    write: false,
    minify: true,
  })
).outputFiles[0].text.replaceAll('</script', '<\\/script')
const notices = [
  'd3-zoom',
  'd3-selection',
  'd3-drag',
  'd3-dispatch',
  'd3-interpolate',
  'd3-color',
  'd3-ease',
  'd3-timer',
  'd3-transition',
  'interactjs',
  'lucide',
]
  .map((p) => readFileSync('node_modules/' + p + '/LICENSE', 'utf8'))
  .join('\n')
const end = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline';style-src 'unsafe-inline'; img-src data: blob:; connect-src 'self'; frame-src about: 'self';base-uri 'none';form-action 'none'"><meta name="color-scheme" content="light">
<title>ProtoFlow Studio</title><style>${read('preview.css')}
${read('flow.css')}</style></head>
<body><svg xmlns="http://www.w3.org/2000/svg" aria-hidden="true" style="position:absolute;width:0;height:0;pointer-events:none"><defs>${symbols}</defs></svg>
<template id="art">${read('art.svg')}</template><main id="root"></main><dialog id="modal"></dialog><div class="flash" role="status" aria-live="polite"></div><input hidden type="file" id="attach" accept="image/png,image/jpeg,image/webp">
<!-- ${notices.replaceAll('--', '- -')} --><script id="data" type="application/json">${data}</script><script id="prototype-player">${player}</script><script>${app}</script></body></html>`
const file = out + '/ProtoFlow-Studio.html'
if (desktop) {
  await build({
    entryPoints: ['server/index.ts'],
    platform: 'node',
    packages: 'external',
    bundle: true,
    format: 'esm',
    target: 'node24',
    outfile: out + '/backend.mjs',
  })
  await build({
    stdin: {
      contents: "import './studio/player.js'; import {slots} from './studio/behavior'; window.pfSlots=slots",
      resolveDir: process.cwd(),
    },
    bundle: true,
    format: 'iife',
    target: 'es2023',
    outfile: out + '/check-player.js',
  })
}
writeFileSync(file, end)
console.log(file)
