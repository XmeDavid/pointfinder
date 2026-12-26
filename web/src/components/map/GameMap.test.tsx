import { describe, it, expect, vi } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import { GameMap } from './GameMap'

let reportError: (event: object) => void = () => {}
let mountMap: () => void = () => {}
let moveByHand: () => void = () => {}
const fitBounds = vi.fn()

// MapLibre GL uses WebGL which isn't available in jsdom
vi.mock('react-map-gl/maplibre', () => ({
  default: ({ children, className, onError, onMoveStart, ref }: {
    children: React.ReactNode
    className?: string
    onError: (event: object) => void
    onMoveStart: (event: object) => void
    ref: (map: unknown) => void
  }) => {
    reportError = onError
    moveByHand = () => onMoveStart({ originalEvent: {} })
    // MapLibre loads on its own time, so the map arrives after the first render.
    mountMap = () => ref({ getMap: () => ({ on: vi.fn(), off: vi.fn() }), fitBounds })
    return <div data-testid="map-container" className={className}>{children}</div>
  },
  NavigationControl: () => <div data-testid="nav-control" />,
}))

describe('GameMap', () => {
  it('renders a map container', () => {
    const { getByTestId } = render(<GameMap />)
    expect(getByTestId('map-container')).toBeInTheDocument()
  })

  it('renders navigation control', () => {
    const { getByTestId } = render(<GameMap />)
    expect(getByTestId('nav-control')).toBeInTheDocument()
  })

  it('renders children inside the map', () => {
    const { getByText } = render(
      <GameMap>
        <div>Test Child</div>
      </GameMap>
    )
    expect(getByText('Test Child')).toBeInTheDocument()
  })

  it('keeps loading when a single tile is missing', () => {
    render(<GameMap />)
    act(() => reportError({ error: new Error('Failed to fetch'), tile: {} }))
    expect(screen.getByRole('status')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('offers a retry when the map style cannot be loaded', () => {
    render(<GameMap />)
    act(() => reportError({ error: new Error('Failed to fetch') }))
    expect(screen.getByRole('alert')).toBeInTheDocument()
    expect(screen.getByRole('button')).toBeInTheDocument()
  })

  it('frames the places once, also when the map arrives after them', () => {
    const points: [number, number][] = [[8.5, 47.3], [8.7, 47.1]]
    const padding = { top: 140, right: 48, bottom: 310, left: 48 }
    const { rerender } = render(<GameMap fitPoints={points} fitPadding={padding} />)
    expect(fitBounds).not.toHaveBeenCalled()
    act(() => mountMap())
    expect(fitBounds).toHaveBeenCalledExactlyOnceWith([[8.5, 47.1], [8.7, 47.3]], { padding, duration: 800 })
    rerender(<GameMap fitPoints={[...points, [9, 48]]} fitPadding={padding} />)
    expect(fitBounds).toHaveBeenCalledOnce()
  })

  it('frames the places again when other panels cover the map, until someone moves it', () => {
    fitBounds.mockClear()
    const points: [number, number][] = [[8.5, 47.3], [8.7, 47.1]]
    const { rerender } = render(<GameMap fitPoints={points} fitPadding={40} />)
    act(() => mountMap())
    rerender(<GameMap fitPoints={points} fitPadding={90} />)
    expect(fitBounds).toHaveBeenCalledTimes(2)
    act(() => moveByHand())
    rerender(<GameMap fitPoints={points} fitPadding={40} />)
    expect(fitBounds).toHaveBeenCalledTimes(2)
  })

  it('applies custom className', () => {
    const { getByTestId } = render(<GameMap className="custom-class" />)
    expect(getByTestId('map-wrapper').className).toContain('custom-class')
  })
})
