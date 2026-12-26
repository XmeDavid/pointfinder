import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { preparePhoto } from './photo'

const photo = (type: string, bytes: number, name = 'IMG_0001.HEIC') => new File([new Uint8Array(bytes)], name, { type })

describe('preparePhoto', () => {
  const drawn: number[][] = []
  let size = { width: 4032, height: 3024 }
  let encodedBytes = 300_000

  beforeEach(() => {
    drawn.length = 0
    size = { width: 4032, height: 3024 }
    encodedBytes = 300_000
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:photo'), revokeObjectURL: vi.fn() }))
    vi.stubGlobal('Image', class {
      src = ''
      get naturalWidth() { return size.width }
      get naturalHeight() { return size.height }
      decode = () => (size.width ? Promise.resolve() : Promise.reject(new Error('unsupported')))
    })
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      fillStyle: '', fillRect: () => {}, drawImage: (_: unknown, ...box: number[]) => { drawn.push(box) },
    } as never)
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done, type) => done(new Blob([new Uint8Array(encodedBytes)], { type })))
  })
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

  it('shrinks a full-size camera photo', async () => {
    const result = await preparePhoto(photo('image/jpeg', 4_000_000, 'IMG_0001.jpeg'))
    expect(drawn).toEqual([[0, 0, 1920, 1440]])
    expect(result).toMatchObject({ name: 'IMG_0001.jpg', type: 'image/jpeg', size: 300_000 })
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:photo')
  })

  it.each(['image/heic', ''])('converts a photo reviewers could not open (type "%s"), even a small one', async (type) => {
    size = { width: 800, height: 600 }
    const result = await preparePhoto(photo(type, 100_000))
    expect(drawn).toEqual([[0, 0, 800, 600]])
    expect(result).toMatchObject({ name: 'IMG_0001.jpg', type: 'image/jpeg' })
  })

  it('leaves small photos alone', async () => {
    const original = photo('image/jpeg', 200_000)
    expect(await preparePhoto(original)).toBe(original)
    expect(drawn).toEqual([])
  })

  it('keeps the original when converting would make it larger', async () => {
    encodedBytes = 900_000
    const original = photo('image/webp', 600_000)
    expect(await preparePhoto(original)).toBe(original)
  })

  it('keeps the original when the device cannot decode it', async () => {
    size = { width: 0, height: 0 }
    const original = photo('image/heic', 2_000_000)
    expect(await preparePhoto(original)).toBe(original)
    expect(URL.revokeObjectURL).toHaveBeenCalled()
  })
})
