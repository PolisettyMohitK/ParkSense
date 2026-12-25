import { useMemo } from 'react'
import { encode } from 'uqr'

/** A QR code as one crisp path. Always dark on white, whatever the theme, so every camera reads it. */
export default function Qr({ value, size = 168, label }: { value: string; size?: number; label: string }) {
  const { path, side } = useMemo(() => {
    const { data, size: modules } = encode(value, { ecc: 'M', border: 0 })
    let d = ''
    data.forEach((row, y) => {
      for (let x = 0; x < modules; x += 1) {
        if (!row[x]) continue
        let run = 1
        while (row[x + run]) run += 1
        d += `M${x} ${y}h${run}v1h-${run}z`
        x += run
      }
    })
    return { path: d, side: modules }
  }, [value])
  return (
    <svg className="qr" role="img" aria-label={label} width={size} height={size} viewBox={`-3 -3 ${side + 6} ${side + 6}`} shapeRendering="crispEdges">
      <path d={path} fill="#07090C" />
    </svg>
  )
}
