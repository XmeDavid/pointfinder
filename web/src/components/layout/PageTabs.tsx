import { useEffect, useRef, type ReactNode } from 'react'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'

export interface PageTabsProps<T extends string> {
  tabs: { value: T; label: ReactNode; testId?: string }[]
  value: T
  onChange: (value: T) => void
  contentTestId?: string
  children: ReactNode
}

/** The parts of one page, looking like a club's own pages do. On a phone the row scrolls, with the open one in view. */
export function PageTabs<T extends string>({ tabs, value, onChange, contentTestId, children }: PageTabsProps<T>) {
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest', inline: 'center' })
  }, [value])
  return (
    <Tabs value={value} onValueChange={(next) => onChange(next as T)}>
      <div ref={list}><TabsList className="flex h-auto justify-start gap-5 overflow-x-auto overflow-y-hidden rounded-none border-b border-border bg-transparent p-0 [scrollbar-width:none]">
        {tabs.map((tab) => (
          <TabsTrigger
            key={tab.value}
            value={tab.value}
            data-testid={tab.testId}
            className="min-h-11 rounded-none border-b-2 border-transparent bg-transparent px-0 shadow-none hover:bg-transparent hover:text-foreground focus-visible:ring-inset focus-visible:ring-offset-0 aria-selected:border-primary aria-selected:bg-transparent aria-selected:font-semibold"
          >
            {tab.label}
          </TabsTrigger>
        ))}
      </TabsList></div>
      <TabsContent value={value} className="mt-7 outline-none" data-testid={contentTestId}>{children}</TabsContent>
    </Tabs>
  )
}
