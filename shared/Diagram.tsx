import { short, type layout, type Route } from './layout'

const palette = {
  main: ['#087967', '#e0f5ee', '主线'],
  branch: ['#2d62b4', '#ebf2ff', '分支'],
  lane: ['#8954b3', '#f4eafd', '跨泳道'],
  link: ['#8954b3', '#f4eafd', '跨页'],
} as const
type Grid = ReturnType<typeof layout>
function Arrow({ r, active }: { r: Route; active: boolean }) {
  const [ink, bg] = palette[r.kind]
  return (
    <g opacity={active ? 1 : 0.16}>
      <title>{r.edge.label}</title>
      <path
        d={r.d}
        stroke={ink}
        strokeWidth={2.5}
        strokeLinejoin="round"
        fill="none"
        markerEnd={'url(#tip-' + r.kind + ')'}
      />
      <circle cx={r.points[0][0]} cy={r.points[0][1]} fill={ink} r={4} />
      <g transform={'translate(' + r.labelX + ' ' + r.labelY + ')'}>
        <rect
          x={-r.labelWidth / 2}
          y="-13"
          width={r.labelWidth}
          height="26"
          rx="8"
          fill={bg}
          stroke={ink}
          strokeOpacity=".24"
        />
        <text textAnchor="middle" fill={ink} y="5" fontSize="15" fontWeight="600">
          {r.label}
        </text>
      </g>
    </g>
  )
}

// This layer is identical in the live board, static HTML and print renderer.
export function Diagram({ grid, title, selected = '' }: { grid: Grid; title: string; selected?: string }) {
  const keys = (Object.keys(palette) as Route['kind'][]).filter((k) => grid.routes.some((r) => r.kind === k))
  const legend = grid.width > 950
  return (
    <svg
      style={{ position: 'absolute', top: 0, left: 0, pointerEvents: 'none' }}
      width={grid.width}
      height={grid.height}
      xmlns="http://www.w3.org/2000/svg"
      fill="#192d3a"
      fontFamily="-apple-system, BlinkMacSystemFont, PingFang SC, sans-serif"
    >
      <defs>
        {keys.map((k) => (
          <marker
            key={k}
            id={'tip-' + k}
            markerWidth="12"
            markerHeight="12"
            refX="11"
            refY="6"
            markerUnits="userSpaceOnUse"
            orient="auto"
          >
            <path d="M0 0L11 6L0 12L2.5 6Z" fill={palette[k][0]} />
          </marker>
        ))}
        <pattern id="dots" width="20" height="20" patternUnits="userSpaceOnUse">
          <circle cx="2" cy="2" r="0.9" fill="#dfe7ea" />
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill="#edf2f5" />
      <text x="60" y="52" fontSize="31" fontWeight="750">
        {short(title, legend ? 14 : 12)}
      </text>
      <text x="60" y="82" fontSize="16" fill="#4a6474">
        全景交互链路　/　{grid.lanes.length} 条泳道　·　{grid.boxes.length} 个页面　·　{grid.routes.length}{' '}
        个跳转
      </text>
      {legend &&
        keys.map((k, i) => (
          <g key={k} transform={'translate(' + (grid.width - 60 - (keys.length - i) * 120) + ' 59)'}>
            <path d="M0 0H38" stroke={palette[k][0]} strokeWidth="2.5" markerEnd={'url(#tip-' + k + ')'} />
            <text x="48" y="6" fontSize="16" fill="#435a6a" fontWeight="600">
              {palette[k][2]}
            </text>
          </g>
        ))}
      {grid.lanes.map((l) => (
        <g key={l.id} transform={'translate(0 ' + l.top + ')'}>
          <rect x="10" width={grid.width - 20} height={l.height} rx="23" fill="#fafcfd" stroke="#d7e2e8" />
          <rect x="10" y="70" width={grid.width - 20} height={l.height - 85} fill="url(#dots)" />
          <rect x="60" y="20" width="88" height="34" rx="9" fill="#114c46" />
          <text x="104" y="43" fill="white" textAnchor="middle" fontSize="16" fontWeight="650">
            {short(l.code, 5)}
          </text>
          <text x="164" y="46" fontSize="24" fontWeight="700">
            {short(l.title, Math.floor((grid.width - 396) / 24))}
          </text>
          <path d={'M60 72H' + (grid.width - 60)} stroke="#dfe7ea" />
        </g>
      ))}
      {grid.routes.map((r) => (
        <Arrow
          key={r.edge.id}
          r={r}
          active={!selected || r.edge.fromNodeId === selected || r.edge.toNodeId === selected}
        />
      ))}
    </svg>
  )
}
