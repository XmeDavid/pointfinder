import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils/cn";
import { PublicPage } from "./PublicPage";

const groups = {
  gettingStarted: ["whatIs", "who", "firstGame", "equipment", "cost"],
  gameSetup: ["bases", "challenges", "assignment", "variables"],
  playing: ["join", "checkIn", "offline", "scores", "lostPhone"],
  operator: ["monitor", "review", "broadcast", "multiple"],
  platform: ["supported", "maps", "languages"],
};

export function FaqPage() {
  const { t } = useTranslation();
  return (
    <PublicPage
      title={t("faq.title")}
      intro={<p>{t("faq.subtitle")}</p>}
      contents={Object.keys(groups).map((id) => ({ id, label: t(`faq.categories.${id}`) }))}
    >
      <div className="flex flex-col gap-14">
        {Object.entries(groups).map(([group, questions]) => (
          <section key={group} id={group} className="scroll-mt-24">
            <h2 className="text-2xl font-bold lg:text-3xl">{t(`faq.categories.${group}`)}</h2>
            <div className="mt-4 divide-y divide-border border-y border-border">
              {questions.map((question) => (
                <div key={question} className="py-5">
                  <h3 className="text-lg font-semibold">{t(`faq.${group}.${question}Q`)}</h3>
                  <p className="mt-1.5 text-pretty leading-relaxed text-muted-foreground">{t(`faq.${group}.${question}A`)}</p>
                </div>
              ))}
            </div>
          </section>
        ))}
        <section>
          <h2 className="text-2xl font-bold">{t("faq.stillAsking")}</h2>
          <p className="mt-1.5 text-muted-foreground">{t("faq.stillAskingBody")} <a href="mailto:info@pointfinder.pt" className="font-semibold text-primary underline underline-offset-4">info@pointfinder.pt</a></p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link to="/register" className={cn(buttonVariants({ size: "lg" }), "h-12 text-base")}>{t("auth.createAccount")}</Link>
            <Link to="/join" className={cn(buttonVariants({ variant: "outline", size: "lg" }), "h-12 text-base")}>{t("auth.haveTeamCode")}</Link>
          </div>
        </section>
      </div>
    </PublicPage>
  );
}
