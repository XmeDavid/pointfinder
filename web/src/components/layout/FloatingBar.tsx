import { useLayoutEffect, useRef } from "react";
import { GlassPanel } from "./GlassPanel";
import { cn } from "@/lib/utils";

const GAP = 12;

/** The bar over the workspace map. It publishes its lower edge as `--workspace-top`,
 *  so panels start below it even when its stage row wraps. */
export function FloatingBar({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const bar = ref.current;
    if (!bar || typeof ResizeObserver === "undefined") return;
    const root = document.documentElement;
    const publish = () => {
      // jsdom has no layout; keep the stylesheet's default there.
      if (bar.offsetHeight) root.style.setProperty("--workspace-top", `${bar.offsetTop + bar.offsetHeight + GAP}px`);
    };
    const observer = new ResizeObserver(publish);
    observer.observe(bar);
    publish();
    return () => {
      observer.disconnect();
      root.style.removeProperty("--workspace-top");
    };
  }, []);

  return (
    <div
      ref={ref}
      data-map-cover
      className={cn(
        "absolute top-2 left-2 right-2 md:top-3 md:left-3 md:right-3 z-30 pointer-events-none",
        className,
      )}
    >
      <GlassPanel className="pointer-events-auto px-2 py-1.5 shadow-panel">{children}</GlassPanel>
    </div>
  );
}
