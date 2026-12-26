/** Where a monitor panel sits: the column beside the map, or on a phone a sheet that leaves the map above it. */
export const sidePanelClass = (isMobile: boolean) =>
  isMobile
    ? 'absolute inset-x-0 bottom-14 max-h-[62%] flex flex-col overflow-hidden'
    : 'absolute bottom-3 right-3 top-[var(--workspace-top)] w-[300px] xl:w-[340px] flex flex-col overflow-hidden'

/** Map width the column covers, at its widest. */
export const COLUMN_WIDTH = 352

/** What the monitor's bars and column cover, so the first look at the map keeps every base clear of them. */
export const livePadding = (isMobile: boolean) =>
  isMobile ? { top: 190, bottom: 250, left: 40, right: 56 } : { top: 175, bottom: 110, left: 60, right: 420 }
