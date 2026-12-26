import { Fragment } from "react";
import { useTranslation } from "react-i18next";
import { BasePin } from "@/components/map/BasePin";
import { cn } from "@/lib/utils";
import { Artwork } from "./Artwork";

const STEPS = ["place", "leave", "send"] as const;

/** From an empty map to teams in the field: three scenes along one path down the page. */
export function HowItWorks() {
  const { t } = useTranslation();
  return (
    <section id="how-it-works" className="scroll-mt-16 px-5 pb-6 pt-16 sm:px-8 lg:pt-28" aria-labelledby="landing-steps-title">
      <div className="mx-auto max-w-7xl">
        <h2 id="landing-steps-title" className="max-w-2xl whitespace-pre-line text-balance text-4xl font-extrabold leading-[1.05] tracking-tight sm:text-5xl">
          {t("landing.steps.title")}
        </h2>
        <ol className="mt-10 lg:mt-14">
          {STEPS.map((step, index) => {
            const flip = index % 2 === 1;
            return (
              <Fragment key={step}>
                <li className="grid items-center gap-6 lg:grid-cols-12 lg:gap-10">
                  <Artwork
                    src={`/landing/${step}.webp`}
                    alt={t(`landing.steps.${step}.alt`)}
                    width={1200}
                    height={960}
                    className={cn("h-auto w-full lg:col-span-7", flip && "lg:order-2")}
                  />
                  <div className={cn("flex gap-4 lg:col-span-5", flip && "lg:order-1")}>
                    <BasePin state="ready" size="lg" text={String(index + 1)} className="shrink-0 self-start" />
                    <div>
                      <h3 className="font-display text-2xl font-bold leading-tight sm:text-3xl">{t(`landing.steps.${step}.title`)}</h3>
                      <p className="mt-3 max-w-md text-pretty text-lg leading-7 text-muted-foreground">{t(`landing.steps.${step}.body`)}</p>
                    </div>
                  </div>
                </li>
                <TrailBetween flip={flip} last={index === STEPS.length - 1} />
              </Fragment>
            );
          })}
        </ol>
      </div>
    </section>
  );
}

/** The dashed path to the next scene, solid once the reader has walked past it. */
function TrailBetween({ flip, last }: { flip: boolean; last: boolean }) {
  const path = last ? "M30 0 C30 60 50 50 50 100" : "M30 0 C30 60 70 40 70 100";
  return (
    <li role="presentation" aria-hidden="true" className={cn("h-20 lg:h-36", flip && "-scale-x-100")}>
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="landing-trail h-full w-full">
        <path d={path} />
        <path d={path} className="landing-trail-walked" />
      </svg>
    </li>
  );
}
