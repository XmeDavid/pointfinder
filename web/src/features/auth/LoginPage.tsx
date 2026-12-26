import { useEffect, useState } from "react";
import axios from "@/platform/axios";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { EntryField, EntryFrame, EntryLink, EntryWay } from "@/components/entry/EntryFrame";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/alert";
import { useAuthStore } from "@/hooks/useAuth";
import { useTranslation } from "react-i18next";
import { SignInGate } from "./SignInGate";
import { SsoEntry } from "./SsoEntry";

function hasParticipantSession(): boolean {
  const state = useAuthStore.getState();
  return state.isAuthenticated && state.user?.role === "participant";
}

/** `/login` leads straight to the login service, or shows the password form where there is none. */
export function LoginPage() {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const from = (useLocation().state as { next?: string } | null)?.next;
  const next = params.get("next") ?? from;
  return (
    <SignInGate password={<PasswordLoginPage />}>
      <SsoEntry
        title={t("auth.signIn")}
        request={{ intent: "login", next: next ?? undefined }}
        failure={params.get("authError")}
        ways={
          <>
            <EntryWay ask={t("auth.newHere")}>
              <EntryLink to="/register">{t("auth.createAccount")}</EntryLink>
            </EntryWay>
            <EntryWay ask={t("auth.playing")}>
              <EntryLink to="/join">{t("auth.haveTeamCode")}</EntryLink>
            </EntryWay>
          </>
        }
      />
    </SignInGate>
  );
}

function PasswordLoginPage() {
  const { t } = useTranslation();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  // A participant session that lands here (a stale phone sign-in, a bookmark)
  // gets the same explanation a fresh participant sign-in gets.
  const [error, setError] = useState(() => (hasParticipantSession() ? t("playerApp.login.participantOnly") : ""));
  const [loading, setLoading] = useState(false);
  const login = useAuthStore((s) => s.login);
  const navigate = useNavigate();

  // ...and is closed, so the guest guard never carries it to the dashboard.
  useEffect(() => {
    if (hasParticipantSession()) useAuthStore.getState().logout();
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      await login(email, password);
      // A player account has nothing to do here; the game lives in the player app.
      if (useAuthStore.getState().user?.role === "participant") {
        useAuthStore.getState().logout();
        setError(t("playerApp.login.participantOnly"));
        return;
      }
      navigate("/dashboard", { replace: true });
    } catch (err: unknown) {
      const response = axios.isAxiosError(err) ? err.response : undefined;
      const code = (response?.data as { code?: string } | undefined)?.code;
      if (code === "ACCOUNT_BLOCKED") {
        setError(t("errors.ACCOUNT_BLOCKED"));
      } else if (axios.isAxiosError(err) && !response) {
        setError(t("auth.offline"));
      } else if (response?.status === 429) {
        setError(t("auth.tooManyAttempts"));
      } else if (response && response.status >= 500) {
        setError(t("auth.serverError"));
      } else {
        setError(t("auth.invalidCredentials"));
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <EntryFrame
      scene="signin"
      title={t("auth.signIn")}
      intro={t("auth.signInDescription")}
      ways={
        <>
          <EntryWay ask={t("auth.newHere")}>
            <EntryLink to="/register">{t("auth.createAccount")}</EntryLink>
          </EntryWay>
          <EntryWay ask={t("auth.playing")}>
            <EntryLink to="/join">{t("auth.haveTeamCode")}</EntryLink>
          </EntryWay>
        </>
      }
    >
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <EntryField id="email" type="email" label={t("auth.email")} value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="username" data-testid="login-email" />
        <EntryField
          id="password"
          type="password"
          label={t("auth.password")}
          aside={<EntryLink to="/forgot-password" className="-my-3.5 text-sm">{t("auth.forgotPassword")}</EntryLink>}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
          autoComplete="current-password"
          data-testid="login-password"
        />
        {error && <Alert>{error}</Alert>}
        <Button type="submit" size="lg" className="h-12 text-base" disabled={loading} data-testid="login-submit">
          {loading ? t("auth.signingIn") : t("auth.signIn")}
        </Button>
      </form>
    </EntryFrame>
  );
}
