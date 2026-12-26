import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { EntryFrame, EntryLink, EntryWay } from "@/components/entry/EntryFrame";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils/cn";

/** Where a participant's verification link lands. There is no organizer profile to show them. */
export function EmailConfirmedPage() {
  const { t } = useTranslation(undefined, { keyPrefix: "playerApp" });
  return (
    <EntryFrame
      scene="welcome"
      title={t("account.emailConfirmedTitle")}
      intro={t("account.emailConfirmedBody")}
      ways={
        <EntryWay ask={t("join.organizing")}>
          <EntryLink to="/login">{t("join.organizerSignIn")}</EntryLink>
        </EntryWay>
      }
    >
      <Link to="/join" className={cn(buttonVariants({ size: "lg" }), "h-12 text-base")}>{t("welcome.joinGame")}</Link>
    </EntryFrame>
  );
}
