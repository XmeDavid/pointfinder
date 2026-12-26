import { useTranslation } from "react-i18next";
import { BasePin } from "@/components/map/BasePin";
import type { BroadcastBase } from "@/lib/api/broadcast";
import { cn } from "@/lib/utils/cn";
import { baseState, type ProgressTally } from "../tally";

interface Props {
  bases: BroadcastBase[];
  tally: ProgressTally;
  totalTeams: number;
  className?: string;
}

/** The bases by name, for a phone where the pins on the map stand too close to read. */
export function BroadcastBases({ bases, tally, totalTeams, className }: Props) {
  const { t } = useTranslation();
  if (bases.length === 0) return null;
  return (
    <section className={cn("px-4 pb-[calc(var(--safe-bottom)+1.5rem)] pt-5", className)}>
      <h2 className="mb-2 text-sm font-semibold text-muted-foreground">{t("nav.bases")}</h2>
      <ul>
        {bases.map((base) => {
          const done = tally.byBase.get(base.id) ?? 0;
          return (
            <li key={base.id} className="flex items-center gap-3 border-t border-border py-2.5">
              <BasePin state={baseState(base.id, tally, totalTeams)} />
              <span className="min-w-0 flex-1 truncate font-medium">{base.name}</span>
              <span className="shrink-0 font-display font-bold tabular-nums" aria-label={t("live.baseTeams", { done, total: totalTeams })}>{done}/{totalTeams}</span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
