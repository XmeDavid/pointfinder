import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { EntryFrame, EntryLink, EntryWay } from "@/components/entry/EntryFrame";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils/cn";

export function NotFoundPage() {
  const { t } = useTranslation();
  return (
    <EntryFrame
      scene="lost"
      title={t("notFound.title")}
      intro={t("notFound.body")}
      ways={
        <>
          <EntryWay ask={t("auth.playing")}>
            <EntryLink to="/join">{t("auth.haveTeamCode")}</EntryLink>
          </EntryWay>
          <EntryWay ask={t("notFound.watching")}>
            <EntryLink to="/live">{t("notFound.liveCode")}</EntryLink>
          </EntryWay>
          <EntryWay ask={t("auth.haveAccount")}>
            <EntryLink to="/login">{t("auth.signIn")}</EntryLink>
          </EntryWay>
        </>
      }
    >
      <Link to="/" className={cn(buttonVariants({ size: "lg" }), "h-12 text-base")}>{t("notFound.home")}</Link>
    </EntryFrame>
  );
}
