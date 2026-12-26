import { Fragment } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { BrandMark } from "@/components/brand";
import { buttonVariants } from "@/components/ui/button";
import { appStoreUrl, GOOGLE_PLAY_URL } from "@/lib/appDownloads";
import { cn } from "@/lib/utils";
import { Artwork } from "./landing/Artwork";
import { Hero } from "./landing/Hero";
import { HowItWorks } from "./landing/HowItWorks";
import { LandingHeader } from "./landing/LandingHeader";
import { Pricing } from "./landing/Pricing";

/** Every call to action creates an account; the header keeps the sign-in link. */
const REGISTER_ROUTE = "/register";

const OSM_COPYRIGHT_URL = "https://www.openstreetmap.org/copyright";
const CARTO_ATTRIBUTION_URL = "https://carto.com/attributions";

const KIT = ["phone", "tags", "map"] as const;
const LIVE = ["review", "rescue", "screen"] as const;

/** The public front page. Its pictures come from `artifacts/mascot-3d`; bands marked `dark` stay night forest in both themes. */
export function LandingPage() {
  const { t } = useTranslation();

  const sections = [
    { id: "how-it-works", label: t("landing.nav.howItWorks") },
    { id: "organizers", label: t("landing.nav.forOrganizers") },
    { id: "pricing", label: t("landing.nav.pricing") },
  ];

  const getStarted = (
    <Link to={REGISTER_ROUTE} className={cn(buttonVariants({ size: "lg" }), "font-semibold")}>
      {t("landing.nav.getStarted")}
    </Link>
  );

  return (
    <div className="min-h-screen overflow-x-clip bg-background text-foreground">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-primary focus:px-4 focus:py-2 focus:text-primary-foreground"
      >
        {t("landing.nav.skipToContent")}
      </a>

      <LandingHeader sections={sections} getStartedHref={REGISTER_ROUTE} />

      <main id="main" tabIndex={-1} className="focus:outline-none">
        <Hero getStartedHref={REGISTER_ROUTE} />
        <HowItWorks />

        <section className="px-5 pb-20 pt-4 sm:px-8 lg:pb-32" aria-labelledby="landing-kit-title">
          <div className="mx-auto max-w-7xl">
            <h2 id="landing-kit-title" className="text-center text-4xl font-extrabold leading-[1.05] tracking-tight sm:text-5xl">
              {t("landing.kit.title")}
            </h2>
            <ul className="mt-10 grid gap-10 sm:grid-cols-3 sm:gap-8">
              {KIT.map((item) => (
                <li key={item} className="flex items-center gap-5 sm:flex-col sm:gap-4 sm:text-center">
                  <Artwork src={`/landing/kit-${item}.webp`} alt="" width={480} height={480} className="h-28 w-28 shrink-0 object-contain sm:h-60 sm:w-60" />
                  <div>
                    <h3 className="font-display text-xl font-bold">{t(`landing.kit.${item}.title`)}</h3>
                    <p className="mt-1.5 max-w-72 text-pretty leading-6 text-muted-foreground">{t(`landing.kit.${item}.body`)}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section id="organizers" className="dark scroll-mt-16 bg-background px-5 py-16 text-foreground sm:px-8 lg:py-28" aria-labelledby="landing-organizers-title">
          <div className="mx-auto max-w-7xl">
            <div className="flex flex-wrap items-end justify-between gap-x-12 gap-y-6">
              <div className="max-w-2xl">
                <h2 id="landing-organizers-title" className="whitespace-pre-line text-balance text-4xl font-extrabold leading-[1.05] tracking-tight sm:text-5xl">
                  {t("landing.organizers.title")}
                </h2>
                <p className="mt-4 text-pretty text-lg leading-7 text-muted-foreground">{t("landing.organizers.body")}</p>
              </div>
              {getStarted}
            </div>

            <figure className="mt-10">
              <div className="landing-workspace">
                <Artwork
                  src="/landing/workspace.webp"
                  alt={t("landing.organizers.screenshotAlt")}
                  width={1600}
                  height={1000}
                  className="landing-workspace-screen"
                />
                <Artwork src="/landing/organizer.webp" alt="" width={640} height={800} className="landing-workspace-guide" />
              </div>
              <figcaption className="mt-3 text-xs leading-5 text-muted-foreground">
                {t("landing.organizers.caption")} <MapAttribution />
              </figcaption>
            </figure>

            <ul className="mt-10 grid gap-8 md:grid-cols-3">
              {LIVE.map((item) => (
                <li key={item}>
                  <h3 className="font-display text-xl font-bold">{t(`landing.organizers.${item}.title`)}</h3>
                  <p className="mt-1.5 max-w-80 text-pretty leading-6 text-muted-foreground">{t(`landing.organizers.${item}.body`)}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <Pricing registerHref={REGISTER_ROUTE} />

        <section className="dark bg-background text-foreground" aria-labelledby="landing-cta-title">
          <div className="mx-auto flex max-w-7xl flex-col items-center px-5 pb-8 pt-16 text-center sm:px-8 lg:pt-24">
            <h2 id="landing-cta-title" className="max-w-3xl text-balance text-4xl font-extrabold leading-[1.05] tracking-tight sm:text-6xl">
              {t("landing.cta.title")}
            </h2>
            <div className="mt-7">{getStarted}</div>
            <Artwork src="/landing/campfire.webp" alt={t("landing.cta.sceneAlt")} width={1600} height={941} className="mt-6 h-auto w-full max-w-5xl" />

            <div className="mt-8 flex w-full flex-col items-center justify-between gap-4 rounded-xl border border-border bg-card px-6 py-5 sm:flex-row sm:text-left">
              <div>
                <p className="font-display text-xl font-bold">{t("landing.cta.playingTitle")}</p>
                <p className="text-muted-foreground">{t("landing.cta.playingBody")}</p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2">
                <Link to="/join" className={buttonVariants({ variant: "secondary" })}>{t("landing.nav.join")}</Link>
                <a href={appStoreUrl()} className={buttonVariants({ variant: "ghost" })} rel="noopener noreferrer" target="_blank" data-testid="landing-download-ios">
                  {t("landing.cta.ios")}
                </a>
                <a href={GOOGLE_PLAY_URL} className={buttonVariants({ variant: "ghost" })} rel="noopener noreferrer" target="_blank" data-testid="landing-download-android">
                  {t("landing.cta.android")}
                </a>
              </div>
            </div>

            <footer className="mt-12 w-full border-t border-border pt-6 text-sm text-muted-foreground">
              <div className="flex flex-col items-center gap-5 md:flex-row md:justify-between">
                <div className="flex items-center gap-3">
                  <BrandMark size={28} tone="current" decorative className="text-foreground" />
                  <span className="font-display text-base font-bold text-foreground">PointFinder</span>
                  <span>{t("landing.footer.tagline")}</span>
                </div>
                <nav aria-label={t("landing.footer.navigation")} className="flex flex-wrap items-center justify-center gap-x-5 gap-y-1">
                  <a href="#pricing" className="py-2 hover:text-foreground">{t("landing.nav.pricing")}</a>
                  <Link to="/faq" className="py-2 hover:text-foreground">{t("faq.label")}</Link>
                  <Link to="/privacy" className="py-2 hover:text-foreground">{t("landing.footer.privacyPolicy")}</Link>
                  <Link to="/login" className="py-2 hover:text-foreground">{t("landing.footer.operatorLogin")}</Link>
                </nav>
              </div>
              <p className="mt-5 text-xs md:text-left">{t("landing.footer.copyright", { year: new Date().getFullYear() })}</p>
            </footer>
          </div>
        </section>
      </main>
    </div>
  );
}

/** "Map data © OpenStreetMap contributors, © CARTO", with the names linked, in any language. */
function MapAttribution() {
  const { t } = useTranslation();
  const links: Record<string, [string, string]> = {
    "[[osm]]": [OSM_COPYRIGHT_URL, "OpenStreetMap"],
    "[[carto]]": [CARTO_ATTRIBUTION_URL, "CARTO"],
  };
  const text = t("landing.organizers.attribution", { osm: "[[osm]]", carto: "[[carto]]" });
  return (
    <span data-testid="landing-map-attribution">
      {text.split(/(\[\[osm\]\]|\[\[carto\]\])/).map((part, index) => {
        const link = links[part];
        if (!link) return <Fragment key={index}>{part}</Fragment>;
        return (
          <a key={index} href={link[0]} className="underline underline-offset-2 hover:text-foreground" rel="noopener noreferrer" target="_blank">
            {link[1]}
          </a>
        );
      })}
    </span>
  );
}
