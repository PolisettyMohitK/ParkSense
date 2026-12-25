import type { CSSProperties, ReactNode } from 'react'
import IdleLotScene from './IdleLotScene'
import { Link } from 'react-router-dom'
import DemoEntry from './DemoEntry'
import { Logo } from './Logo'

export interface AuthLayoutProps {
  headline: string
  blurb?: string
  form: ReactNode
  footer?: ReactNode
  /** Offer the demo below the form. */
  demo?: boolean
}

/**
 * Split layout: an idle HoloLot slab on the left, a minimal form on glass at the
 * right. On mobile the scene becomes a dimmed backdrop behind the form.
 */
export default function AuthLayout({
  headline,
  blurb,
  form,
  footer,
  demo = false,
}: AuthLayoutProps) {
  return (
    <div className="auth-shell">
      <div className="auth-scene" aria-hidden>
        <IdleLotScene height="100%" />
      </div>

      <div className="auth-form">
        <div className="auth-form-inner">
          <Link to="/" aria-label="ParkSense home" style={{ display: 'inline-block', textDecoration: 'none', marginBottom: 40 }}>
            <Logo size={26} />
          </Link>
          <div className="auth-hero">
            <h1 style={headlineStyle}>{headline}</h1>
            {blurb ? <p style={blurbStyle}>{blurb}</p> : null}
          </div>
          {form}
          {demo ? (
            <div style={demoStyle}>
              <p style={{ margin: '0 0 12px', fontSize: 14, color: 'var(--color-text-secondary)' }}>Just looking? Try it with sample data.</p>
              <DemoEntry quiet />
            </div>
          ) : null}
          {footer ? <div style={footerStyle}>{footer}</div> : null}
        </div>
      </div>
    </div>
  )
}

const demoStyle: CSSProperties = { marginTop: 28, paddingTop: 24, borderTop: '1px solid var(--color-hairline)' }

const headlineStyle: CSSProperties = {
  fontSize: 'clamp(28px, 3.2vw, 38px)',
  lineHeight: 1.12,
  letterSpacing: '-0.02em',
  fontWeight: 600,
  margin: '0 0 10px',
}

const blurbStyle: CSSProperties = {
  fontSize: 15,
  lineHeight: 1.55,
  color: 'var(--color-text-secondary)',
  margin: '0 0 28px',
  maxWidth: 380,
}

const footerStyle: CSSProperties = {
  marginTop: 28,
  paddingTop: 20,
  borderTop: '1px solid var(--color-hairline)',
  fontSize: 14,
  color: 'var(--color-text-secondary)',
  textAlign: 'center',
}
