import type { BayRow } from './rows'

/** One camera looking over 14 bays at four moments. Computer-made pictures, so the right answer is known. */
export const SAMPLE_RATIO = 16 / 9
export const SAMPLE_FRAMES = [
  { key: 'morning', name: '8 am', src: '/camera/morning.jpg', taken: [2, 5, 9, 13] },
  { key: 'noon', name: '1 pm', src: '/camera/noon.jpg', taken: [1, 2, 4, 5, 6, 8, 9, 11, 12, 14] },
  { key: 'evening', name: '6 pm', src: '/camera/evening.jpg', taken: [3, 4, 6, 7, 10, 11, 13] },
] as const

export const SAMPLE_ROWS: BayRow[] = [
  { count: 7, corners: [[0.2658, 0.2872], [0.7676, 0.3073], [0.8034, 0.4273], [0.2177, 0.3998]] },
  { count: 7, corners: [[0.1243, 0.6186], [0.8739, 0.6636], [0.9628, 0.9615], [0.009, 0.8886]] },
]
