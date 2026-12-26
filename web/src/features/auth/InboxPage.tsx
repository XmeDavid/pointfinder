import { useTranslation } from "react-i18next";
import { EntryFrame, EntryLink, EntryWay } from "@/components/entry/EntryFrame";
import { Button } from "@/components/ui/button";

interface InboxPageProps {
  email: string;
  body: string;
  onOtherAddress: () => void;
}

/** The next step is in an email. Shows where it went, because a typo there is the usual reason nothing arrives. */
export function InboxPage({ email, body, onOtherAddress }: InboxPageProps) {
  const { t } = useTranslation();
  return (
    <EntryFrame
      scene="inbox"
      title={t("auth.checkInbox")}
      intro={body}
      ways={
        <EntryWay ask={t("auth.haveAccount")}>
          <EntryLink to="/login">{t("auth.signIn")}</EntryLink>
        </EntryWay>
      }
    >
      <p className="break-words font-display text-xl font-semibold" role="status">{email}</p>
      <p className="text-sm text-muted-foreground">{t("auth.nothingArrived")}</p>
      <Button type="button" variant="outline" size="lg" className="h-12 text-base" onClick={onOtherAddress}>{t("auth.otherAddress")}</Button>
    </EntryFrame>
  );
}
