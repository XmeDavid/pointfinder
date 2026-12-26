import type { CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils/cn";
import type { ProgressTally, RankedTeam } from "../tally";

interface Props {
  teams: RankedTeam[];
  tally: ProgressTally;
  totalBases: number;
}

/** Past this many teams a wide screen sets them in two columns. */
export const ONE_COLUMN = 18;

/** Rows share the height of the screen, so six teams read from the back of the room and thirty still fit. */
export function BroadcastStandings({ teams, tally, totalBases }: Props) {
  const { t } = useTranslation();
  if (teams.length === 0) return <p className="text-muted-foreground lg:text-xl">{t("live.noTeams")}</p>;
  const dense = teams.length > 9;
  const columns = teams.length > ONE_COLUMN ? 2 : 1;
  return (
    <ol
      className={cn("grid min-h-0 flex-1 grid-cols-1 content-start gap-x-8 overflow-y-auto lg:grid-flow-col lg:auto-cols-fr lg:grid-cols-none", dense ? "lg:grid-rows-[repeat(var(--teams),minmax(1.5rem,3.75rem))] xl:grid-rows-[repeat(var(--rows),minmax(1.75rem,3.75rem))]" : "lg:grid-rows-[repeat(var(--rows),minmax(4rem,7.5rem))]")}
      style={{ "--teams": teams.length, "--rows": Math.ceil(teams.length / columns) } as CSSProperties}
    >
      {teams.map((team) => {
        const done = tally.byTeam.get(team.teamId) ?? team.completedChallenges;
        return (
          <li key={team.teamId} className={cn("flex min-w-0 items-center gap-3 border-t border-border", dense ? "py-1.5 lg:py-0" : "py-3 lg:gap-5 lg:py-1")}>
            <span className={cn("w-7 shrink-0 text-center font-display font-bold tabular-nums", dense ? "text-lg" : "text-2xl lg:w-10 lg:text-4xl", team.rank > 1 && "text-muted-foreground")}>{team.rank}</span>
            <span className={cn("shrink-0 rounded-full ring-2 ring-foreground/25", dense ? "h-3.5 w-3.5" : "h-4 w-4 lg:h-6 lg:w-6")} style={{ backgroundColor: team.color }} aria-hidden />
            <span className="min-w-0 flex-1">
              <span className={cn("block truncate font-display font-semibold leading-tight", dense ? cn("text-lg", columns === 1 && "lg:text-2xl") : "text-xl lg:text-[clamp(1.5rem,1.7vw,2.25rem)]")}>{team.teamName}</span>
              {!dense && <Steps done={Math.min(done, totalBases)} total={totalBases} label={t("live.basesDone", { done, total: totalBases })} />}
            </span>
            <span className={cn("shrink-0 font-display font-bold tabular-nums", dense ? cn("text-xl", columns === 1 && "lg:text-3xl") : "text-3xl lg:text-[clamp(2rem,2.6vw,3.25rem)]")}>
              {team.points}<span className="sr-only"> {t("common.pts")}</span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/** The team's trail in small: one stop per base, solid up to where it got. Long trails are only told in words. */
function Steps({ done, total, label }: { done: number; total: number; label: string }) {
  return (
    <span className="mt-1 flex items-center gap-2.5 text-sm text-muted-foreground lg:text-base">
      {total > 0 && total <= 12 && (
        <span className="flex items-center" aria-hidden>
          {Array.from({ length: total }, (_, index) => (
            <span key={index} className="flex items-center">
              {index > 0 && <span className={cn("h-0.5 w-1.5 lg:w-2.5", index < done ? "bg-success" : "bg-border")} />}
              <span className={cn("h-2.5 w-2.5 rounded-full border-2 lg:h-3 lg:w-3", index < done ? "border-success bg-success" : "border-muted-foreground/50")} />
            </span>
          ))}
        </span>
      )}
      <span className={cn("min-w-0 truncate", total > 0 && total <= 12 && "sr-only 2xl:not-sr-only")}>{label}</span>
    </span>
  );
}
