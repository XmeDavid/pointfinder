import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { EntryField, EntryFrame, EntryLink, EntryWay } from "@/components/entry/EntryFrame";
import { Button, buttonVariants } from "@/components/ui/button";
import { Alert } from "@/components/ui/alert";
import { useTranslation } from "react-i18next";
import axios from "@/platform/axios";
import { API_URL } from "@/lib/api/config";
import { cn } from "@/lib/utils/cn";
import { authErrorMessage } from "./authErrors";

export function ResetPasswordPage() {
  const { t } = useTranslation();
  const { token } = useParams<{ token: string }>();
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState<false | { role?: string }>(false);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (password.length < 8) {
      setError(t("auth.passwordTooShort"));
      return;
    }
    if (password !== confirmPassword) {
      setError(t("auth.passwordsNoMatch"));
      return;
    }
    setLoading(true);
    try {
      const { data } = await axios.post<{ role?: string }>(`${API_URL}/auth/reset-password`, { token, password });
      setSuccess({ role: data?.role });
    } catch (err) {
      setError(authErrorMessage(err, t("auth.resetPasswordError")));
    } finally {
      setLoading(false);
    }
  };

  if (success) {
    const participant = success.role === "participant";
    return (
      <EntryFrame scene="welcome" title={t("auth.passwordChanged")} intro={participant ? undefined : t("auth.resetPasswordSuccess")}>
        {participant ? (
          <p className="text-muted-foreground lg:text-lg" role="status" data-testid="reset-participant-hint">{t("auth.resetPasswordParticipant")}</p>
        ) : (
          <Link to="/login" className={cn(buttonVariants({ size: "lg" }), "h-12 text-base")}>{t("auth.signIn")}</Link>
        )}
      </EntryFrame>
    );
  }

  return (
    <EntryFrame
      scene="signin"
      title={t("auth.chooseNewPassword")}
      intro={t("auth.resetPasswordDescription")}
      back={{ to: "/login" }}
      ways={
        <EntryWay ask={t("auth.linkExpired")}>
          <EntryLink to="/forgot-password">{t("auth.getNewLink")}</EntryLink>
        </EntryWay>
      }
    >
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <EntryField id="password" type="password" label={t("auth.newPassword")} hint={t("auth.passwordHint")} value={password} onChange={(e) => setPassword(e.target.value)} required minLength={8} autoComplete="new-password" />
        <EntryField id="confirm" type="password" label={t("auth.confirmPassword")} value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} required autoComplete="new-password" />
        {error && <Alert>{error}</Alert>}
        <Button type="submit" size="lg" className="h-12 text-base" disabled={loading}>
          {loading ? t("auth.resettingPassword") : t("auth.resetPassword")}
        </Button>
      </form>
    </EntryFrame>
  );
}
