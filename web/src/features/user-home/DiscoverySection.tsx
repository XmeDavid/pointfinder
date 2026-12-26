import { lazy, Suspense, useEffect, useState } from "react";
import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Flag, List, LocateFixed, Map as MapIcon, Search, X } from "lucide-react";
import type {
  ExploreGameResponse,
  ExplorePageResponse,
  ExploreQuery,
  PlayerAuthResponse,
  PublicationReportRequest,
} from "@pointfinder/api";
import { useAccountSession, useServices } from "@/app/player/services";
import { getDeviceId } from "@/app/player/device";
import { useAuthStore } from "@/lib/auth/store";
import apiClient from "@/lib/api/client";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { LoadingState } from "@/components/feedback/LoadingState";
import { EmptyState } from "@/components/feedback/EmptyState";
import { ErrorState } from "@/components/feedback/ErrorState";
import { SurfacePanel } from "@/components/layout/SurfacePanel";
import { StatusBadge } from "@/components/status";
import { cn } from "@/lib/utils/cn";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";
import { DiscoveryCard } from "./DiscoveryCard";
import { useNearbyGames } from "./useNearbyGames";
import { ContentLanguageTag } from "@/components/data/ContentLanguageTag";
import { ReportListingForm } from "./ReportListingForm";

const ExperienceMap = lazy(() =>
  import("./ExperienceMap").then((m) => ({ default: m.ExperienceMap })),
);

/** Published games are part of Home, using the account's authenticated session. */
export function DiscoverySection() {
  const { t } = useTranslation(undefined, { keyPrefix: "experience" });
  const navigate = useNavigate();
  const online = useOnlineStatus();
  const session = useAccountSession();
  const services = useServices();
  const user = useAuthStore((s) => s.user);
  const queryClient = useQueryClient();
  const signedIn = session.kind === "operator" || !!user;
  const identity = session.kind === "operator" ? session.userId : user?.id;
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [showMap, setShowMap] = useState(false);
  const [selected, setSelected] = useState<ExploreGameResponse | null>(null);
  const [opening, setOpening] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [reporting, setReporting] = useState(false);
  const nearby = useNearbyGames();
  useEffect(() => {
    const timer = setTimeout(() => setSearch(query.trim()), 250);
    return () => clearTimeout(timer);
  }, [query]);
  const params: ExploreQuery = {
    q: search || undefined,
    featured: filter === "featured" || undefined,
    ...(filter === "nearby" && nearby.origin
      ? { lng: nearby.origin[0], lat: nearby.origin[1], radiusKm: 50 }
      : {}),
    size: 20,
  };
  const listings = useInfiniteQuery({
    queryKey: ["account", identity, "explore", params],
    initialPageParam: 0,
    queryFn: async ({ pageParam }) =>
      session.kind === "operator"
        ? services.account.api.explore.list({ ...params, page: pageParam })
        : (
            await apiClient.get<ExplorePageResponse>("/explore/games", {
              params: { ...params, page: pageParam },
            })
          ).data,
    getNextPageParam: (last) => (last.hasMore ? last.page + 1 : undefined),
    enabled: signedIn,
    staleTime: 30_000,
  });
  const games = listings.data?.pages.flatMap((page) => page.items ?? []) ?? [];
  const narrowed = !!search || filter !== "all";
  /** Nothing is published yet, so there is nothing to search. */
  const nothingYet = listings.isSuccess && !games.length && !narrowed;
  const mappedGame = games.find(
    (game) => game.lng !== null && game.lat !== null,
  );
  const center: [number, number] | undefined =
    filter === "nearby" && nearby.origin
      ? nearby.origin
      : mappedGame
        ? [mappedGame.lng!, mappedGame.lat!]
        : undefined;
  function selectGame(game: ExploreGameResponse) {
    setSelected(game);
    setJoinError(null);
    setReporting(false);
  }
  async function reportGame(
    game: ExploreGameResponse,
    body: PublicationReportRequest,
  ) {
    if (session.kind === "operator") {
      await services.account.api.explore.report(game.gameId, body);
    } else {
      await apiClient.post(`/explore/games/${game.gameId}/report`, body);
    }
  }
  async function joinGame(game: ExploreGameResponse) {
    setOpening(true);
    setJoinError(null);
    try {
      const request = {
        displayName:
          session.kind === "operator" ? session.userName : (user?.name ?? ""),
        deviceId: await getDeviceId(),
      };
      const response =
        session.kind === "operator"
          ? await services.account.api.explore.join(game.gameId, request)
          : (
              await apiClient.post<PlayerAuthResponse>(
                `/explore/games/${game.gameId}/join`,
                request,
              )
            ).data;
      await services.client.session.setPlayer(response);
      await queryClient.invalidateQueries({ queryKey: ["account", identity] });
      navigate("/map");
    } catch (error) {
      const failure = error as {
        code?: string;
        status?: number;
        response?: { status?: number; data?: { code?: string } };
      };
      const code = failure.response?.data?.code ?? failure.code;
      setJoinError(
        code === "DEVICE_ALREADY_IN_DIFFERENT_TEAM"
          ? "discoveryOtherTeam"
          : code === "TEAM_FULL"
            ? "teamFull"
          : code === "PUBLICATION_ADMISSION_CLOSED" ||
              (failure.status ?? failure.response?.status) === 404
            ? "admissionClosed"
            : "discoveryJoinError",
      );
      void listings.refetch();
    } finally {
      setOpening(false);
    }
  }
  return (
    <section aria-label={t("nextDiscovery")} className="mt-12">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <h2 className="font-display text-2xl font-bold">{t("nextDiscovery")}</h2>
        {signedIn && !nothingYet && (
          <Button variant="ghost" className="h-11" aria-pressed={showMap} onClick={() => setShowMap(!showMap)}>
            {showMap ? <List size={17} aria-hidden /> : <MapIcon size={17} aria-hidden />}
            {t(showMap ? "hideMap" : "showMap")}
          </Button>
        )}
      </div>
      {!signedIn ? (
        <SurfacePanel padding="md" className="flex flex-wrap items-center justify-between gap-4">
          <p className="max-w-prose text-muted-foreground">{t("discoverAccountHint")}</p>
          <Button variant="outline" className="h-11" onClick={() => navigate("/account")}>{t("saveProgress")}</Button>
        </SurfacePanel>
      ) : nothingYet ? (
        <SurfacePanel padding="md">
          <p className="font-medium">{t("noGames")}</p>
          <p className="mt-1 text-sm text-muted-foreground">{t("noGamesYetHint")}</p>
        </SurfacePanel>
      ) : (
        <>
          <div className="mb-5 flex flex-wrap items-center gap-2">
            <label className="flex min-h-11 w-full min-w-0 items-center gap-2 rounded-full border border-border bg-card pl-4 focus-within:ring-2 focus-within:ring-ring sm:w-80">
              <Search size={17} className="shrink-0 text-muted-foreground" aria-hidden />
              <span className="sr-only">{t("search")}</span>
              <input
                className="h-11 min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground sm:text-sm"
                placeholder={t("search")}
                value={query}
                maxLength={100}
                onChange={(e) => setQuery(e.target.value)}
              />
              {query && (
                <button type="button" className="grid h-11 w-11 shrink-0 cursor-pointer place-items-center" aria-label={t("clear")} onClick={() => setQuery("")}>
                  <X size={16} aria-hidden />
                </button>
              )}
            </label>
            {["all", "featured", "nearby"].map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={filter === value}
                onClick={() => {
                  setFilter(value);
                  if (value === "nearby" && !nearby.origin) void nearby.locate();
                }}
                className={cn(
                  "inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-full border px-4 text-sm font-medium transition-colors",
                  filter === value ? "border-primary bg-primary/10 text-foreground" : "border-border bg-card text-muted-foreground hover:text-foreground",
                )}
              >
                {value === "nearby" && <LocateFixed size={15} aria-hidden />}
                {t(value)}
              </button>
            ))}
          </div>
          {filter === "nearby" && <p role="status" className="mb-4 text-sm text-muted-foreground">{t(`location.${nearby.status}`)}</p>}
          {!online && <p role="status" className="mb-4 text-sm text-muted-foreground">{t("discoveryOffline")}</p>}
          <div className={cn(showMap && "grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]")}>
            {showMap && (
              <section data-testid="discovery-map" aria-label={t("discoveryMap")} className="relative h-80 overflow-hidden rounded-lg border border-border bg-[var(--pf-color-surface-map)] lg:order-last lg:h-[32rem]">
                <Suspense fallback={<LoadingState />}>
                  <ExperienceMap games={games} selectedId={selected?.gameId} onSelect={selectGame} center={center} zoom={10} />
                </Suspense>
              </section>
            )}
            <div aria-busy={listings.isFetching} className={cn("grid content-start gap-4", !showMap && games.length && "sm:grid-cols-2 lg:grid-cols-3")}>
              {listings.isPending ? (
                online && <LoadingState label={t("loadingGames")} />
              ) : listings.isError && !games.length ? (
                <ErrorState title={t("connectionError")} retryLabel={t("retry")} onRetry={() => void listings.refetch()} retrying={listings.isFetching} />
              ) : games.length ? (
                games.map((game) => (
                  <DiscoveryCard key={game.gameId} game={game} selected={selected?.gameId === game.gameId} onSelect={selectGame} />
                ))
              ) : (
                <EmptyState
                  scene="no-results"
                  title={t("noGames")}
                  description={t("noGamesHint")}
                  action={
                    <Button
                      variant="outline"
                      className="mt-2 h-11"
                      onClick={() => {
                        setQuery("");
                        setFilter("all");
                      }}
                    >
                      {t("showAll")}
                    </Button>
                  }
                />
              )}
            </div>
          </div>
          {listings.isError && !!games.length && (
            <p role="alert" className="mt-3 text-sm">
              {t("discoveryStale")}{" "}
              <Button variant="ghost" onClick={() => void listings.refetch()}>
                {t("retry")}
              </Button>
            </p>
          )}
          {listings.hasNextPage && (
            <Button variant="outline" className="mt-6 h-11" disabled={listings.isFetchingNextPage} onClick={() => void listings.fetchNextPage()}>
              {t("moreGames")}
            </Button>
          )}
        </>
      )}
      <Dialog
        open={selected !== null}
        onOpenChange={(open) => {
          if (!open && !opening) setSelected(null);
        }}
      >
        <DialogContent
          onClose={() => {
            if (!opening) setSelected(null);
          }}
        >
          {selected && reporting && (
            <>
              <DialogTitle className="text-xl break-words">
                {t("report.title")}
              </DialogTitle>
              <div className="mt-4">
                <ReportListingForm
                  title={selected.title}
                  online={online}
                  onSubmit={(body) => reportGame(selected, body)}
                  onBack={() => setReporting(false)}
                />
              </div>
            </>
          )}
          {selected && !reporting && (
            <>
              <p className="pr-10 text-sm text-muted-foreground">{selected.place}</p>
              <DialogTitle className="mt-1 break-words pr-10 font-display text-2xl font-bold leading-tight">
                {selected.title}
              </DialogTitle>
              <div className="mt-4">
                <StatusBadge
                  tone={selected.gameStatus === "live" ? "success" : selected.gameStatus === "setup" ? "info" : "muted"}
                  label={t(`gameStatus.${selected.gameStatus}`)}
                />
              </div>
              <p className="text-sm text-muted-foreground leading-relaxed mt-4 whitespace-pre-line break-words">
                {selected.summary}
              </p>
              <p className="text-sm text-muted-foreground mt-3">
                {selected.organizer}
              </p>
              {/* Players judge whether they can follow the challenges before joining. */}
              <ContentLanguageTag
                code={selected.contentLanguage}
                showUnknown
                className="mt-2 text-sm text-muted-foreground"
              />
              <p className="text-sm mt-5">
                {t(
                  selected.joined
                    ? "alreadyPlaying"
                    : selected.gameStatus === "setup"
                      ? "upcomingHint"
                      : selected.joinable
                        ? "openToJoinHint"
                        : "codeRequiredHint",
                )}
              </p>
              {!online && (
                <p role="status" className="mt-3 text-sm">
                  {t("discoveryOffline")}
                </p>
              )}
              {joinError && (
                <p role="alert" className="text-sm text-destructive mt-3">
                  {t(joinError)}
                </p>
              )}
              {selected.joined || selected.joinable ? (
                <Button
                  className="w-full mt-5"
                  disabled={opening || !online}
                  onClick={() => void joinGame(selected)}
                >
                  {t(selected.joined ? "continue" : "startExploring")}
                </Button>
              ) : (
                selected.gameStatus === "live" && (
                  <Button
                    className="w-full mt-5"
                    onClick={() => navigate("/join")}
                  >
                    {t("joinCode")}
                  </Button>
                )
              )}
              <Button
                className="w-full mt-3"
                variant="outline"
                disabled={opening}
                onClick={() => setSelected(null)}
              >
                {t("backToDiscoveries")}
              </Button>
              {/* OW-06: public listings are organizer-written; anyone signed in can flag one. */}
              <Button
                className="w-full mt-2 min-h-11 text-muted-foreground"
                variant="ghost"
                size="sm"
                disabled={opening}
                onClick={() => setReporting(true)}
                data-testid="discovery-report"
              >
                <Flag className="h-4 w-4" aria-hidden />
                {t("report.open")}
              </Button>
            </>
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}
