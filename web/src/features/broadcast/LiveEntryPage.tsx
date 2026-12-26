import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { CodeField } from "@/components/entry/CodeField";
import { EntryFrame, EntryLink, EntryWay } from "@/components/entry/EntryFrame";
import { Button } from "@/components/ui/button";

// Broadcast codes are 6 chars for games created before the V57 hardening
// and 10 chars after, so accept any code within that range.
const MIN_CODE_LENGTH = 6;
const MAX_CODE_LENGTH = 10;

/** Asks for the code of a live page. `badCode` is one that just failed, kept so it can be fixed. */
export function LiveEntryPage({ badCode }: { badCode?: string }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [code, setCode] = useState(badCode ?? "");

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (code.length >= MIN_CODE_LENGTH) navigate(`/live/${code.toUpperCase()}`);
  };

  return (
    // Dark like the big screen it opens, so a projector does not flash.
    <div className="dark">
      <EntryFrame
        scene="signin"
        title={t("live.entryTitle")}
        intro={t("live.description")}
        ways={
          <EntryWay ask={t("auth.playing")}>
            <EntryLink to="/join">{t("auth.haveTeamCode")}</EntryLink>
          </EntryWay>
        }
      >
        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <CodeField id="live-code" label={t("live.codeLabel")} value={code} onChange={setCode} maxLength={MAX_CODE_LENGTH} error={code === badCode && t("live.notFound")} autoFocus />
          <Button type="submit" size="lg" className="h-12 text-base" disabled={code.length < MIN_CODE_LENGTH || code === badCode}>
            {t("live.viewGame")}
          </Button>
        </form>
      </EntryFrame>
    </div>
  );
}
