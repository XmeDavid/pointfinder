import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { BasePin } from './BasePin'

describe('BasePin', () => {
  it('shows its state, name and what is waiting', () => {
    const { container } = render(<BasePin state="submitted" label="Mill bridge" waiting={12} />)
    expect(container.querySelector('[data-state="submitted"]')).not.toBeNull()
    expect(screen.getByText('Mill bridge')).toBeInTheDocument()
    expect(screen.getByText('9+')).toBeInTheDocument()
  })

  it('draws a tally and clamps progress', () => {
    const { container } = render(<BasePin state="checked_in" text="7/6" progress={7 / 6} />)
    expect(screen.getByText('7/6')).toBeInTheDocument()
    expect(container.querySelectorAll('circle')[1]).toHaveAttribute('stroke-dashoffset', '0')
  })
})
