import { useState } from "react";
import type { CSSProperties } from "react";
import { Check, X } from "lucide-react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { BasePin } from "@/components/map/BasePin";
import { Button, buttonVariants } from "@/components/ui/button";
import { useIsDark } from "@/hooks/useIsDark";
import { cn } from "@/lib/utils";
import { Artwork } from "./Artwork";
import { BOARD_ASPECT, STOPS, type StopId } from "./board";

/**
 * The front page opens with the product itself: a board with four bases, one question each, answered by
 * looking at the picture. It never blocks the page; reading on or signing up needs none of it.
 */
export function Hero({ getStartedHref }: { getStartedHref: string }) {
  const { t } = useTranslation();
  const dark = useIsDark();
  const [current, setCurrent] = useState<StopId>(STOPS[0].id);
  const [solved, setSolved] = useState<StopId[]>([]);
  const [wrong, setWrong] = useState<number[]>([]);
  const [said, setSaid] = useState("");
  const [picture, setPicture] = useState<"loading" | "shown" | "missing">("loading");

  const stop = STOPS.find((s) => s.id === current)!;
  const finished = solved.length === STOPS.length;
  const name = (id: StopId) => t(`landing.board.${id}.name`);

  const goTo = (id: StopId) => {
    setCurrent(id);
    setWrong([]);
    setSaid("");
  };

  const answer = (index: number) => {
    if (index !== stop.answer) {
      setWrong([...wrong, index]);
      setSaid(t("landing.board.wrong"));
      return;
    }
    const done = [...solved, stop.id];
    setSolved(done);
    setWrong([]);
    const next = STOPS.find((s) => !done.includes(s.id));
    if (next) setCurrent(next.id);
    setSaid(next ? t("landing.board.right", { base: name(next.id) }) : "");
  };

  const again = () => {
    setSolved([]);
    goTo(STOPS[0].id);
  };

  return (
    <section className="landing-hero" aria-labelledby="landing-hero-title">
      <div className="landing-hero-copy landing-reveal">
        <h1 id="landing-hero-title" className="text-balance text-[clamp(2.5rem,4.6vw,4.25rem)] font-extrabold leading-[1.02] tracking-tight">
          {t("landing.hero.title")}
        </h1>
        <p className="mt-4 max-w-md text-pretty text-lg leading-7 text-muted-foreground">{t("landing.hero.tagline")}</p>
        <div className="mt-6 flex flex-wrap items-center gap-3">
          <Link to={getStartedHref} className={cn(buttonVariants({ size: "lg" }), "font-semibold")}>
            {t("landing.nav.getStarted")}
          </Link>
          <a href="#how-it-works" className={buttonVariants({ variant: "ghost", size: "lg" })}>
            {t("landing.hero.secondaryCta")}
          </a>
        </div>
      </div>

      {picture !== "missing" && (
        <>
          <div
            className="landing-board landing-reveal landing-reveal-late"
            style={{ "--x": stop.pin[0] / 100, "--y": stop.pin[1] / 100, "--aspect": BOARD_ASPECT } as CSSProperties}
          >
            <div className="landing-board-land" data-loading={picture === "loading" || undefined}>
              <Artwork
                key={dark ? "night" : "day"}
                src={dark ? "/landing/board-night.webp" : "/landing/board-day.webp"}
                alt={t("landing.board.alt")}
                loading="eager"
                fetchPriority="high"
                width={2070}
                height={1000}
                className="h-full w-full"
                onLoad={() => setPicture("shown")}
                onMissing={() => setPicture("missing")}
              />
              <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full" aria-hidden="true">
                {STOPS.map((s) => (
                  <path key={s.id} d={s.trail} className={cn("landing-route", solved.includes(s.id) && "landing-route-walked")} />
                ))}
              </svg>
              <ul aria-label={t("landing.board.bases")}>
                {STOPS.map((s) => {
                  const done = solved.includes(s.id);
                  return (
                    <li key={s.id} className="absolute" style={{ left: `${s.pin[0]}%`, top: `${s.pin[1]}%` }}>
                      <button
                        type="button"
                        aria-label={done ? t("landing.board.solvedBase", { base: name(s.id) }) : name(s.id)}
                        aria-pressed={s.id === current}
                        disabled={done}
                        onClick={() => goTo(s.id)}
                        className="landing-board-pin focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <BasePin state={done ? "completed" : "ready"} size={s.id === current ? "lg" : "md"} label={name(s.id)} />
                      </button>
                    </li>
                  );
                })}
              </ul>
              <div className="landing-board-team" style={{ "--tx": stop.team[0], "--ty": stop.team[1] } as CSSProperties}>
                <Artwork src="/landing/team.webp" alt="" loading="eager" width={360} height={360} className="w-full" />
              </div>
            </div>
          </div>

          <div className="landing-board-card landing-reveal landing-reveal-late" data-testid="landing-board-card">
            {finished ? (
              <>
                <h2 className="text-2xl font-bold leading-tight">{t("landing.board.finishedTitle")}</h2>
                <p className="mt-2 leading-6 text-muted-foreground">{t("landing.board.finishedBody")}</p>
                <Link to={getStartedHref} className={cn(buttonVariants(), "mt-5 w-full font-semibold")}>
                  {t("landing.board.makeYours")}
                </Link>
                <Button variant="ghost" className="mt-2 w-full" onClick={again}>
                  {t("landing.board.again")}
                </Button>
              </>
            ) : (
              <>
                <p className="text-sm font-medium text-muted-foreground">
                  {t("landing.board.progress", { n: STOPS.indexOf(stop) + 1, total: STOPS.length })}
                </p>
                <h2 className="mt-0.5 text-2xl font-bold leading-tight">{name(stop.id)}</h2>
                <p id="landing-board-question" className="mt-2 leading-6">
                  {t(`landing.board.${stop.id}.question`)}
                </p>
                <div role="group" aria-labelledby="landing-board-question" className="mt-4 grid gap-2">
                  {([0, 1, 2] as const).map((index) => {
                    const missed = wrong.includes(index);
                    return (
                      <Button
                        key={index}
                        variant="outline"
                        className={cn("h-11 justify-between bg-card text-base", missed && "text-muted-foreground line-through")}
                        disabled={missed}
                        onClick={() => answer(index)}
                      >
                        {t(`landing.board.${stop.id}.answers.${index}`)}
                        {missed && <X className="h-4 w-4" aria-hidden="true" />}
                      </Button>
                    );
                  })}
                </div>
              </>
            )}
            <p role="status" className={cn("flex items-start gap-2 text-sm leading-5", said && "mt-3")}>
              {said && !wrong.length && <Check className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden="true" />}
              {said}
            </p>
          </div>
        </>
      )}
    </section>
  );
}
