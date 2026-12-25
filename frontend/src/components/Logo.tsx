import { useTheme } from '@mui/material'

/** One parking bay, open at the bottom like a painted bay, with the sensor's dot inside: a P that sees. */
export const LOGO_PATH = 'M7.5 29.5V5H20.5L25.5 10V16.5L20.5 21.5H14'

export function LogoMark({ size = 28, ink = 'currentColor', dot }: { size?: number; ink?: string; dot?: string }) {
  const theme = useTheme()
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden focusable="false" style={{ display: 'block', flexShrink: 0 }}>
      <path d={LOGO_PATH} fill="none" stroke={ink} strokeWidth={5} />
      <circle cx={15.8} cy={13.2} r={2.9} fill={dot ?? theme.stark.holo} />
    </svg>
  )
}

export function Logo({ size = 24 }: { size?: number }) {
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: size * 0.36, color: 'var(--color-text-primary)' }}>
      <LogoMark size={size} />
      <span style={{ fontSize: size * 0.72, fontWeight: 600, letterSpacing: '-0.025em', whiteSpace: 'nowrap', lineHeight: 1 }}>ParkSense</span>
    </span>
  )
}
