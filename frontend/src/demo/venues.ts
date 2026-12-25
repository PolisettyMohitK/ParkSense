import type { PlaceCategory } from '../types'

export interface VenueSeed {
  slug: string
  name: string
  category: PlaceCategory
  address: string
  latitude: number
  longitude: number
  /** Rupees per hour; null where parking is free for visitors. */
  rate: number | null
  hours: string
  amenities: string
  cover: string
  photos: string[]
  zones: number
  baysPerZone: number
  /** Share of bays taken at a typical busy hour. */
  occupancy: number
  description: string
}

/** Mirrors backend MarketplaceSeeder, so the demo and a freshly seeded server show the same city. */
export const VENUES: VenueSeed[] = [
  {
    slug: 'banjara', name: 'Banjara Hills Campus', category: 'OFFICE', address: 'Road No. 1, Banjara Hills',
    latitude: 17.4156, longitude: 78.4353, rate: null, hours: 'Open 24 hours', amenities: 'EV_CHARGING,COVERED,CCTV',
    cover: '/places/campus-banjara.jpg', photos: ['/places/campus-banjara.jpg', '/places/campus-banjara-b.jpg'],
    zones: 1, baysPerZone: 12, occupancy: 0.4,
    description: 'Central Banjara Hills corporate office campus with complimentary employee & visitor parking.',
  },
  {
    slug: 'roastery', name: 'Roastery Coffee House', category: 'CAFE', address: 'Road No. 45, Jubilee Hills',
    latitude: 17.4325, longitude: 78.4072, rate: null, hours: '8:00 AM – 11:00 PM', amenities: 'VALET,COVERED,CCTV',
    cover: '/places/cafe-1.jpg', photos: ['/places/cafe-1.jpg', '/places/cafe-1-b.jpg', '/places/cafe-1-c.jpg'],
    zones: 1, baysPerZone: 14, occupancy: 0.5,
    description: 'Specialty coffee house with complimentary customer parking and valet service.',
  },
  {
    slug: 'roastccx', name: 'Roast CCX', category: 'CAFE', address: 'Road No. 36, Jubilee Hills',
    latitude: 17.43, longitude: 78.405, rate: null, hours: '7:30 AM – 11:30 PM', amenities: 'EV_CHARGING,CCTV,COVERED',
    cover: '/places/cafe-roast.jpg', photos: ['/places/cafe-roast.jpg', '/places/cafe-roast-b.jpg'],
    zones: 1, baysPerZone: 12, occupancy: 0.4,
    description: 'Artisan roastery with dedicated customer parking and dual EV chargers.',
  },
  {
    slug: 'concu', name: 'Conçū Bakery & Pâtisserie', category: 'CAFE', address: 'Road No. 21, Jubilee Hills',
    latitude: 17.4385, longitude: 78.411, rate: null, hours: '10:00 AM – 11:00 PM', amenities: 'VALET,CCTV',
    cover: '/places/bakery-concu.jpg', photos: ['/places/bakery-concu.jpg', '/places/bakery-concu-b.jpg'],
    zones: 1, baysPerZone: 10, occupancy: 0.6,
    description: 'Premium patisserie & dessert lounge with complimentary guest valet parking.',
  },
  {
    slug: 'tatva', name: 'Tatva Fine Dining', category: 'RESTAURANT', address: 'Road No. 36, Jubilee Hills',
    latitude: 17.4312, longitude: 78.4065, rate: null, hours: '12:00 PM – 11:30 PM', amenities: 'VALET,COVERED,CCTV',
    cover: '/places/restaurant.jpg', photos: ['/places/restaurant.jpg', '/places/restaurant-b.jpg', '/places/restaurant-c.jpg'],
    zones: 1, baysPerZone: 16, occupancy: 0.65,
    description: 'Fine vegetarian dining with dedicated customer parking and complimentary valet.',
  },
  {
    slug: 'inorbit', name: 'Inorbit Mall Cyberabad', category: 'MALL', address: 'Mindspace, Madhapur',
    latitude: 17.434, longitude: 78.386, rate: 40, hours: '10:00 AM – 11:00 PM', amenities: 'EV_CHARGING,COVERED,CCTV,VALET',
    cover: '/places/inorbit.jpg', photos: ['/places/inorbit.jpg'],
    zones: 2, baysPerZone: 24, occupancy: 0.66,
    description: 'Multi-level structured parking facility with DC fast chargers, CCTV and smart bays.',
  },
  {
    slug: 'sarath', name: 'Sarath City Capital Mall', category: 'MALL', address: 'Gachibowli - Miyapur Rd, Kondapur',
    latitude: 17.458, longitude: 78.362, rate: 50, hours: '10:00 AM – 11:00 PM', amenities: 'EV_CHARGING,COVERED,CCTV,VALET',
    cover: '/places/sarath-city-b.jpg', photos: ['/places/sarath-city-b.jpg'],
    zones: 3, baysPerZone: 20, occupancy: 0.62,
    description: 'Retail mall with multi-level basement parking and automated bay guidance.',
  },
  {
    slug: 'cyber', name: 'Cyber Towers Tech Park', category: 'OFFICE', address: 'Hitec City, Madhapur',
    latitude: 17.4504, longitude: 78.3808, rate: 30, hours: '7:00 AM – 11:00 PM', amenities: 'EV_CHARGING,COVERED,CCTV',
    cover: '/places/cybertowers.jpg', photos: ['/places/cybertowers.jpg'],
    zones: 2, baysPerZone: 28, occupancy: 0.76,
    description: 'Flagship IT hub with automated barrier gates, visitor parking, and 24/7 security.',
  },
  {
    slug: 'aig', name: 'AIG Hospitals', category: 'HOSPITAL', address: 'Mindspace Road, Gachibowli',
    latitude: 17.442, longitude: 78.358, rate: 20, hours: 'Open 24 hours', amenities: 'CCTV,COVERED',
    cover: '/places/aig-hospital.jpg', photos: ['/places/aig-hospital.jpg', '/places/aig-hospital-b.jpg'],
    zones: 2, baysPerZone: 20, occupancy: 0.8,
    description: 'Super-speciality medical campus with 24/7 priority emergency drop-off & multi-level parking.',
  },
  {
    slug: 'itc', name: 'ITC Kohenur', category: 'HOTEL', address: 'Knowledge City, HITEC City',
    latitude: 17.437, longitude: 78.382, rate: null, hours: 'Open 24 hours', amenities: 'VALET,COVERED,CCTV,EV_CHARGING',
    cover: '/places/itc-kohenur.jpg', photos: ['/places/itc-kohenur.jpg', '/places/itc-kohenur-b.jpg'],
    zones: 1, baysPerZone: 18, occupancy: 0.45,
    description: 'Luxury five-star hotel with complimentary guest valet and covered basement suites.',
  },
]

/** Two rush hours (local time) and how much busier a weekend is, per kind of place. */
export const RUSH: Record<string, [number, number, number]> = {
  OFFICE: [9, 18, 0.25],
  MALL: [13, 20, 1.6],
  CAFE: [11, 19, 1.4],
  RESTAURANT: [13, 20, 1.4],
  HOSPITAL: [10, 18, 0.8],
  HOTEL: [12, 20, 1.2],
}
