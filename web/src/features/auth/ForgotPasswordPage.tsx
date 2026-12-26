import { useState } from "react";
import { EntryField, EntryFrame, EntryLink, EntryWay } from "@/components/entry/EntryFrame";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/alert";
import { useTranslation } from "react-i18next";
import axios from "@/platform/axios";
import { API_URL } from "@/lib/api/config";
import { authErrorMessage } from "./authErrors";
import { InboxPage } from "./InboxPage";

export function ForgotPasswordPage() {
  const { t } = useTranslation();
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      await axios.post(`${API_URL}/auth/forgot-password`, { email });
      setSuccess(true);
    } catch (err) {
      setError(authErrorMessage(err, t("auth.forgotPasswordError")));
    } finally {
      setLoading(false);
    }
  };

  if (success) return <InboxPage email={email} body={t("auth.forgotPasswordSuccess")} onOtherAddress={() => setSuccess(false)} />;

  return (
    <EntryFrame
      scene="signin"
      title={t("auth.forgotPasswordTitle")}
      intro={t("auth.forgotPasswordDescription")}
      back={{ to: "/login" }}
      ways={
        <EntryWay ask={t("auth.rememberedIt")}>
          <EntryLink to="/login">{t("auth.signIn")}</EntryLink>
        </EntryWay>
      }
    >
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <EntryField id="email" type="email" label={t("auth.email")} value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="username" />
        {error && <Alert>{error}</Alert>}
        <Button type="submit" size="lg" className="h-12 text-base" disabled={loading}>
          {loading ? t("common.sending") : t("auth.sendResetLink")}
        </Button>
      </form>
    </EntryFrame>
  );
}
