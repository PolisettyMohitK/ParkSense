import type { CSSProperties, ReactNode } from 'react'

/** A titled region of a page. Title on the left, one quiet action on the right. */
export default function Panel({ title, note, action, children, style, flush = false }: { title: string; note?: ReactNode; action?: ReactNode; children: ReactNode; style?: CSSProperties; flush?: boolean }) {
  return (
    <section className={flush ? 'panel panel-flush' : 'panel'} aria-label={title} style={style}>
      <header className="panel-head">
        <div style={{ minWidth: 0 }}>
          <h2>{title}</h2>
          {note ? <p>{note}</p> : null}
        </div>
        {action}
      </header>
      {children}
    </section>
  )
}
