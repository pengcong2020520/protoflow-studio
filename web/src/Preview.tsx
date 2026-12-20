import { useRef, useLayoutEffect, useState } from 'react'
import { frameDoc } from '../../shared/render'
export function Preview({ html, title }: { html: string; title: string }) {
  const ref = useRef<HTMLDivElement>(null)
  const [scale, set] = useState(0.8)
  useLayoutEffect(() => {
    const o = new ResizeObserver(([e]) => set(e.contentRect.width / 375))
    o.observe(ref.current!)
    return () => o.disconnect()
  }, [])
  return (
    <div ref={ref} className="preview">
      <iframe
        title={title}
        width="375"
        height="706"
        sandbox=""
        tabIndex={-1}
        srcDoc={frameDoc(html)}
        style={{ transform: 'scale(' + scale + ')' }}
      />
    </div>
  )
}
