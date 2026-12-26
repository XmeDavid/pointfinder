import { cn } from "@/lib/utils/cn";

/** The phone's own place on the player map. */
export function TeamLocationMarker({ stale = false, heading }: { stale?: boolean; heading?: number | null }) {
  return (
    <div className="relative flex h-6 w-6 items-center justify-center" aria-hidden>
      {!stale && <span className="absolute inset-0 rounded-full bg-info/25 motion-safe:animate-ping" />}
      <span className={cn("h-3.5 w-3.5 rounded-full border-2 border-background shadow", stale ? "bg-muted-foreground" : "bg-info")} />
      {typeof heading === "number" && !stale && (
        <span className="absolute -top-1 h-0 w-0 border-x-[5px] border-b-[7px] border-x-transparent border-b-info" style={{ transform: `rotate(${heading}deg)`, transformOrigin: "50% 160%" }} />
      )}
    </div>
  );
}
