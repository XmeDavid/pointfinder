import { useMemo } from "react";
import type { ReactNode } from "react";
import { Link, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import axios from "@/platform/axios";
import { broadcastApi } from "@/lib/api/broadcast";
import type { BroadcastTeam } from "@/lib/api/broadcast";
import { useBroadcastWebSocket } from "@/hooks/useBroadcastWebSocket";
import { BrandLockup } from "@/components/brand";
import { Scene } from "@/components/illustration/Scene";
import type { SceneName } from "@/components/illustration/scenes";
import { LoadingState } from "@/components/feedback/LoadingState";
import { cn } from "@/lib/utils/cn";
import { BroadcastMap } from "./components/BroadcastMap";
import { BroadcastBases } from "./components/BroadcastBases";
import { BroadcastStandings, ONE_COLUMN } from "./components/BroadcastStandings";
import { rankTeams, tallyProgress } from "./tally";
import { LiveEntryPage } from "./LiveEntryPage";

const REFETCH_MS = 15_000;

/** The big screen: made to be read across a room, and to look after itself from before the start to after the end. */
export function LiveBroadcastPage() {
  const { t, i18n } = useTranslation();
  const { code = "" } = useParams<{ code: string }>();
  const upperCode = code.toUpperCase();
  const queryClient = useQueryClient();

  // One poll brings everything, including the start and the end of the game. The
  // websocket refreshes the three moving parts in between.
  const game = useQuery({
    queryKey: ["broadcast-data", upperCode],
    queryFn: async () => {
      const data = await broadcastApi.getData(upperCode);
      queryClient.setQueryData(["broadcast-leaderboard", upperCode], data.leaderboard);
      queryClient.setQueryData(["broadcast-locations", upperCode], data.locations);
      queryClient.setQueryData(["broadcast-progress", upperCode], data.progress);
      return data;
    },
    enabled: !!upperCode,
    retry: false,
    refetchInterval: (query) => (isUnknownCode(query.state.error) ? false : REFETCH_MS),
    refetchIntervalInBackground: true,
  });
  const part = { enabled: !!game.data, staleTime: Infinity };
  const { data: leaderboard = [] } = useQuery({ ...part, queryKey: ["broadcast-leaderboard", upperCode], queryFn: () => broadcastApi.getLeaderboard(upperCode) });
  const { data: locations = [] } = useQuery({ ...part, queryKey: ["broadcast-locations", upperCode], queryFn: () => broadcastApi.getLocations(upperCode) });
  const { data: progress = [] } = useQuery({ ...part, queryKey: ["broadcast-progress", upperCode], queryFn: () => broadcastApi.getProgress(upperCode) });
  const socketError = useBroadcastWebSocket(game.data?.gameId, upperCode);

  const ranked = useMemo(() => rankTeams(leaderboard), [leaderboard]);
  const tally = useMemo(() => tallyProgress(progress), [progress]);

  if (isUnknownCode(game.error)) return <LiveEntryPage key={upperCode} badCode={upperCode} />;
  if (!game.data) {
    return game.isError ? (
      <Stage scene="offline" title={t("live.offline")} body={t("live.offlineHint")} />
    ) : (
      <div className="dark min-h-dvh bg-background text-foreground"><LoadingState label={t("common.loading")} className="min-h-dvh" /></div>
    );
  }

  const { gameName, gameStatus, teams, bases, tileSource } = game.data;
  const standings = <BroadcastStandings teams={ranked} tally={tally} totalBases={bases.length} />;

  if (gameStatus === "setup") {
    return (
      <Stage scene="welcome" code={upperCode} kicker={t("live.startingSoon")} title={gameName} body={t("live.startingBody")}>
        <TeamChips teams={teams} />
      </Stage>
    );
  }

  if (gameStatus === "ended") {
    const winners = ranked.filter((team) => team.rank === 1 && team.points > 0);
    return (
      <Stage
        scene="finished"
        code={upperCode}
        kicker={winners.length === 0 ? t("live.gameOver") : t(winners.length > 1 ? "live.tie" : "live.winner")}
        title={winners.length === 0 ? gameName : new Intl.ListFormat(i18n.language).format(winners.map((team) => team.teamName))}
        body={winners.length === 0 ? t("live.thanks") : `${gameName}. ${t("live.thanks")}.`}
        aside={<Panel title={t("live.finalStandings")}>{standings}</Panel>}
      />
    );
  }

  const online = !socketError && !game.isError;
  return (
    <div className="dark flex min-h-dvh flex-col bg-background text-foreground lg:h-dvh lg:overflow-hidden">
      <TopBar code={upperCode}>
        <span className="flex items-center gap-2 text-sm font-semibold lg:text-xl" role="status">
          <span className={cn("h-2.5 w-2.5 rounded-full lg:h-3.5 lg:w-3.5", online ? "bg-success" : "bg-warning")} aria-hidden />
          {t(online ? "live.live" : "live.reconnecting")}
        </span>
      </TopBar>
      <main className={cn("flex flex-1 flex-col lg:grid lg:min-h-0 lg:grid-cols-[minmax(0,1fr)_minmax(24rem,34%)]", ranked.length > ONE_COLUMN && "xl:grid-cols-[minmax(0,1fr)_46%]")}>
        <section className="flex min-h-0 flex-col lg:order-last lg:border-l lg:border-border">
          <h1 className="px-4 pt-4 text-3xl font-bold leading-tight text-balance break-words lg:px-8 lg:pt-7 lg:text-[clamp(2.25rem,3vw,4rem)]">{gameName}</h1>
          <Panel title={t("live.standings")}>{standings}</Panel>
        </section>
        <div className="h-[24rem] lg:h-auto">
          <BroadcastMap bases={bases} teams={teams} locations={locations} tally={tally} tileSource={tileSource} />
        </div>
        <BroadcastBases bases={bases} tally={tally} totalTeams={teams.length} className="lg:hidden" />
      </main>
    </div>
  );
}

/** The server answered and does not know this code. No answer, or a server in trouble, is worth another try. */
function isUnknownCode(error: unknown): boolean {
  const status = axios.isAxiosError(error) ? error.response?.status : undefined;
  return status === 400 || status === 404;
}

function TopBar({ code, children }: { code?: string; children?: ReactNode }) {
  const { t } = useTranslation();
  return (
    <header className="flex shrink-0 items-center justify-between gap-4 border-b border-foreground/10 pb-3 pl-[calc(var(--safe-left)+1rem)] pr-[calc(var(--safe-right)+1rem)] pt-[calc(var(--safe-top)+0.75rem)] lg:px-8 lg:py-4">
      <Link to="/" className="rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><BrandLockup size={30} className="text-lg lg:text-2xl" /></Link>
      <div className="flex items-center gap-4 lg:gap-8">
        {children}
        {code && <span className="hidden text-muted-foreground sm:block lg:text-xl">{t("live.codeLabel")} <span className="font-mono font-semibold tracking-wider text-foreground">{code}</span></span>}
      </div>
    </header>
  );
}

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex min-h-0 flex-1 flex-col px-4 py-4 lg:px-8 lg:pb-6">
      <h2 className="mb-2 text-sm font-semibold text-muted-foreground lg:mb-3 lg:text-xl">{title}</h2>
      {children}
    </div>
  );
}

interface StageProps {
  scene: SceneName;
  code?: string;
  kicker?: string;
  title: string;
  body: string;
  children?: ReactNode;
  aside?: ReactNode;
}

/** Before the start and after the end there is nothing to follow on a map, so the guide holds the stage. */
function Stage({ scene, code, kicker, title, body, children, aside }: StageProps) {
  return (
    <div className="welcome-forest dark flex min-h-dvh flex-col text-foreground lg:h-dvh">
      <TopBar code={code} />
      <main className={cn("mx-auto flex w-full max-w-[110rem] flex-1 flex-col items-center gap-x-12 lg:min-h-0 lg:px-12", aside ? "lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,28rem)] lg:grid-rows-[auto_minmax(0,1fr)] xl:grid-cols-[25%_minmax(0,1fr)_38%] xl:grid-rows-1" : "lg:flex-row")}>
        <div className={cn("flex w-full items-end justify-center self-stretch", aside ? "lg:row-start-2 lg:min-h-0 xl:row-start-1" : "lg:w-[36%] lg:shrink-0")}>
          <Scene name={scene} size={720} eager className={cn("h-56 w-auto lg:h-auto", aside ? "lg:h-full xl:h-auto xl:w-[128%] xl:max-w-none" : "lg:max-h-full lg:w-full")} />
        </div>
        <div className={cn("w-full min-w-0 px-4 pb-8 pt-6 lg:px-0 lg:py-10", aside && "lg:col-start-1 lg:row-start-1 xl:col-start-2 xl:py-10")}>
          {kicker && <p className="text-lg font-semibold text-muted-foreground lg:text-3xl">{kicker}</p>}
          <h1 className={cn("mt-1 text-4xl font-bold leading-[1.05] text-balance break-words", aside ? "lg:text-[clamp(3rem,5vw,6.5rem)]" : "lg:text-[clamp(3rem,6vw,7.5rem)]")}>{title}</h1>
          <p className="mt-3 text-pretty text-muted-foreground lg:mt-6 lg:text-2xl">{body}</p>
          {children}
        </div>
        {aside && <div className="flex w-full min-w-0 flex-1 bg-background/80 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:max-h-[calc(100%-4rem)] lg:rounded-2xl lg:pt-2 xl:col-start-3 xl:row-span-1">{aside}</div>}
      </main>
    </div>
  );
}

function TeamChips({ teams }: { teams: BroadcastTeam[] }) {
  return (
    <ul className="mt-6 flex flex-wrap gap-x-6 gap-y-3 lg:mt-10 lg:gap-x-10 lg:gap-y-5">
      {teams.map((team) => (
        <li key={team.id} className="flex min-w-0 items-center gap-2.5 font-display text-lg font-semibold lg:gap-3.5 lg:text-3xl">
          <span className="h-3.5 w-3.5 shrink-0 rounded-full ring-2 ring-foreground/30 lg:h-5 lg:w-5" style={{ backgroundColor: team.color }} aria-hidden />
          <span className="truncate">{team.name}</span>
        </li>
      ))}
    </ul>
  );
}
