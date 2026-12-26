/** The longest side the Android app has always sent: enough to judge an answer, quick to upload outdoors. */
const MAX_SIDE = 1920
const QUALITY = 0.8
/** Photos this small upload quickly as they are. */
const SMALL_BYTES = 500_000
/** Formats every reviewer's browser can show. Anything else (HEIC, GIF, AVIF) is converted. */
const SHOWN_EVERYWHERE = new Set(['image/jpeg', 'image/png', 'image/webp'])

/**
 * Turns a camera or library photo into an upright JPEG that is quick to send. Returns the file
 * unchanged when that would not help or when this device cannot decode it.
 */
export async function preparePhoto(file: File): Promise<File> {
  const usable = SHOWN_EVERYWHERE.has(file.type)
  if (file.type && !file.type.startsWith('image/')) return file
  if (usable && file.size <= SMALL_BYTES) return file
  let url: string | undefined
  try {
    url = URL.createObjectURL(file)
    const image = new Image()
    image.src = url
    await image.decode()
    const scale = Math.min(1, MAX_SIDE / Math.max(image.naturalWidth, image.naturalHeight))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
    const context = canvas.getContext('2d')
    if (!context) return file
    // JPEG has no transparency; without this, see-through areas turn black.
    context.fillStyle = 'white'
    context.fillRect(0, 0, canvas.width, canvas.height)
    // Browsers apply the photo's orientation tag when drawing, so the result is upright.
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', QUALITY))
    if (!blob || (usable && blob.size >= file.size)) return file
    return new File([blob], `${file.name.replace(/\.[^.]*$/, '')}.jpg`, { type: 'image/jpeg', lastModified: file.lastModified })
  } catch {
    return file
  } finally {
    if (url) URL.revokeObjectURL(url)
  }
}
