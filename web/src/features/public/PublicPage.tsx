import type { ReactNode } from "react";
import { ArrowLeft, ChevronDown } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate } from "react-router-dom";
import { BrandLockup } from "@/components/brand";
import { isNative } from "@/platform/runtime";
import { LandingHeader } from "./landing/LandingHeader";

interface PublicPageProps {
  title: string;
  intro: ReactNode;
  contents: { id: string; label: string }[];
  children: ReactNode;
}

const link = "rounded-sm underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** A page to read: the site's header, a list of what is on it, and one comfortable column. */
export function PublicPage({ title, intro, contents, children }: PublicPageProps) {
  const { t } = useTranslation();
  const list = (
    <ul className="flex flex-col">
      {contents.map(({ id, label }) => (
        <li key={id}><a href={`#${id}`} className={`${link} flex min-h-11 items-center py-1 text-muted-foreground hover:text-foreground lg:min-h-9 lg:text-sm`}>{label}</a></li>
      ))}
    </ul>
  );
  return (
    <div className="flex min-h-dvh flex-col bg-background text-foreground">
      {isNative() ? <AppBar /> : <LandingHeader sections={[]} getStartedHref="/register" />}
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 pb-16 pt-10 sm:px-6 lg:px-8 lg:pb-24 lg:pt-16">
        <div className="max-w-2xl">
          <h1 className="text-4xl font-bold leading-tight text-balance lg:text-5xl">{title}</h1>
          <div className="mt-4 flex flex-col gap-3 text-pretty text-muted-foreground lg:text-lg">{intro}</div>
        </div>
        <div className="mt-8 lg:mt-14 lg:grid lg:grid-cols-[15rem_minmax(0,42rem)] lg:gap-16">
          <nav aria-label={t("privacyPage.contents")}>
            <details className="group rounded-lg border border-border bg-card px-4 lg:hidden">
              <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 rounded-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
                {t("privacyPage.contents")} <ChevronDown className="h-5 w-5 transition-transform group-open:rotate-180 motion-reduce:transition-none" aria-hidden />
              </summary>
              <div className="pb-3">{list}</div>
            </details>
            <div className="sticky top-24 hidden max-h-[calc(100dvh-7rem)] overflow-y-auto lg:block">
              <h2 className="mb-2 text-lg font-semibold">{t("privacyPage.contents")}</h2>
              {list}
            </div>
          </nav>
          <div className="mt-10 min-w-0 lg:mt-0">{children}</div>
        </div>
      </main>
      <footer className="border-t border-border">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-8 gap-y-3 px-4 pb-[calc(var(--safe-bottom)+1.5rem)] pt-6 text-sm sm:px-6 lg:px-8">
          <BrandLockup size={24} />
          <nav aria-label="PointFinder" className="flex flex-wrap gap-x-6">
            {[["/join", "auth.haveTeamCode"], ["/login", "auth.signIn"], ["/live", "live.entryTitle"], ["/faq", "faq.title"], ["/privacy", "landing.footer.privacyPolicy"]].map(([to, label]) => (
              <Link key={to} to={to} className={`${link} inline-flex min-h-11 items-center`}>{t(label)}</Link>
            ))}
          </nav>
        </div>
      </footer>
    </div>
  );
}

/** Inside the app these pages open from the settings, so they need a way back and room for the status bar. */
function AppBar() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const back = () => { if (window.history.state?.idx > 0) navigate(-1); else navigate("/"); };
  return (
    <header className="sticky top-0 z-10 border-b border-border bg-background pb-1 pl-[calc(var(--safe-left)+0.25rem)] pt-[calc(var(--safe-top)+0.25rem)]">
      <button type="button" onClick={back} className="inline-flex min-h-11 items-center gap-2 rounded-md px-3 font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <ArrowLeft className="h-5 w-5" aria-hidden /> {t("common.back")}
      </button>
    </header>
  );
}
