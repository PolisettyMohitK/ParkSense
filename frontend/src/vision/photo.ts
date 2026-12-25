import type { Picture } from './detect'

/** Detail beyond this adds time, not accuracy. */
const MAX_WIDTH = 1280

function sizeOf(source: HTMLImageElement | HTMLVideoElement): [number, number] {
  return source instanceof HTMLVideoElement ? [source.videoWidth, source.videoHeight] : [source.naturalWidth, source.naturalHeight]
}

/** Pixels of a picture or of the current video frame. They stay in memory; nothing is uploaded. */
export function pixelsOf(source: HTMLImageElement | HTMLVideoElement): Picture {
  const [w, h] = sizeOf(source)
  const scale = Math.min(1, MAX_WIDTH / w)
  const width = Math.max(1, Math.round(w * scale))
  const height = Math.max(1, Math.round(h * scale))
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) throw new Error('This browser cannot read pictures')
  context.imageSmoothingQuality = 'high'
  context.drawImage(source, 0, 0, width, height)
  return { width, height, data: context.getImageData(0, 0, width, height).data }
}

export function loadPhoto(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('That file is not a picture this browser can open'))
    image.src = url
  })
}
