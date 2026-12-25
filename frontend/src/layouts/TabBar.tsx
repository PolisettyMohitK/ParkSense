import { NavLink } from 'react-router-dom'
import type { RailItem } from './RailSidebar'

/** Thumb-reach navigation for drivers on phones. */
export default function TabBar({ items }: { items: RailItem[] }) {
  return (
    <nav className="tab-bar" aria-label="Primary">
      {items.map((item) => (
        <NavLink key={item.to} to={item.to} end={item.end}>
          {item.icon}
          {SHORT[item.to] ?? item.label}
        </NavLink>
      ))}
    </nav>
  )
}

const SHORT: Record<string, string> = { '/reservations': 'Parking', '/vehicles': 'Vehicles', '/profile': 'You' }
