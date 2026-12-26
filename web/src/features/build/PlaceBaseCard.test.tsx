import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { PlaceBaseCard, type PlaceBaseCardProps } from './PlaceBaseCard'
import { currentLocation } from './currentLocation'

vi.mock('./currentLocation', () => ({ currentLocation: vi.fn() }))
const locate = vi.mocked(currentLocation)

function setup(props: Partial<PlaceBaseCardProps> = {}) {
  const all = { first: true, spot: null, onFound: vi.fn(), onPlace: vi.fn(), ...props }
  return { ...all, ...render(<PlaceBaseCard {...all} />) }
}
const permission = (state: string) =>
  Object.defineProperty(navigator, 'permissions', { configurable: true, value: { query: () => Promise.resolve({ state }) } })

afterEach(() => {
  locate.mockReset()
  Reflect.deleteProperty(navigator, 'permissions')
})

describe('PlaceBaseCard', () => {
  it('finds pasted coordinates, and asks before it places anything', async () => {
    const { onFound, onPlace } = setup()
    await userEvent.type(screen.getByTestId('place-paste'), '38.7223, -9.1393{Enter}')
    expect(onFound).toHaveBeenCalledWith({ lat: 38.7223, lng: -9.1393 })
    expect(onPlace).not.toHaveBeenCalled()
  })

  it('says what it needs when the text is no place', async () => {
    const { onFound } = setup()
    await userEvent.type(screen.getByTestId('place-paste'), 'the old oak{Enter}')
    expect(screen.getByRole('alert')).toHaveTextContent('We could not read a place')
    expect(onFound).not.toHaveBeenCalled()
  })

  it('uses the location on request and tells how sure it is', async () => {
    locate.mockResolvedValue({ lat: 1, lng: 2, accuracy: 64 })
    const { onFound, rerender } = setup()
    await userEvent.click(screen.getByTestId('place-use-location'))
    expect(onFound).toHaveBeenCalledWith({ lat: 1, lng: 2 })
    rerender(<PlaceBaseCard first spot={{ lat: 1, lng: 2 }} onFound={onFound} onPlace={vi.fn()} />)
    expect(screen.getByText(/about 64 m/)).toBeInTheDocument()
    expect(screen.getByTestId('place-confirm')).toBeEnabled()
  })

  it('explains a refused location and leaves the other ways open', async () => {
    locate.mockRejectedValue(new Error('denied'))
    setup()
    await userEvent.click(screen.getByTestId('place-use-location'))
    expect(await screen.findByRole('alert')).toHaveTextContent('may not use your location')
    expect(screen.getByTestId('place-paste')).toBeEnabled()
  })

  it('looks around only when the location was already allowed', async () => {
    permission('prompt')
    const onNearby = vi.fn()
    const { unmount } = setup({ onNearby })
    await Promise.resolve()
    expect(locate).not.toHaveBeenCalled()
    unmount()
    permission('granted')
    locate.mockResolvedValue({ lat: 5, lng: 6, accuracy: 10 })
    setup({ onNearby })
    await vi.waitFor(() => expect(onNearby).toHaveBeenCalled())
  })
})
