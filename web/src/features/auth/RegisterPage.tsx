import { useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { EntryField, EntryFrame, EntryLink, EntryWay } from "@/components/entry/EntryFrame";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/alert";
import { useAuthStore } from "@/hooks/useAuth";
import { useTranslation } from "react-i18next";
import axios from "@/platform/axios";
import { API_URL } from "@/lib/api/config";
import { authErrorMessage } from "./authErrors";
import { InboxPage } from "./InboxPage";
import { InvitePage } from "./InvitePage";
import { SignInGate } from "./SignInGate";
import { SsoEntry } from "./SsoEntry";

/** Becoming an organizer: at the login service, or with the forms where there is none. */
export function RegisterPage() {
  const { t } = useTranslation();
  const { token } = useParams<{ token: string }>();
  return (
    <SignInGate password={<PasswordRegisterPage />}>
      {token ? <InvitePage token={token} /> : (
        <SsoEntry
          title={t("auth.createYourAccount")}
          request={{ intent: "register_operator", next: "/dashboard" }}
          failure={null}
          ways={
            <EntryWay ask={t("auth.playing")}>
              <EntryLink to="/join">{t("auth.haveTeamCode")}</EntryLink>
            </EntryWay>
          }
        />
      )}
    </SignInGate>
  );
}

function PasswordRegisterPage() {
  const { t } = useTranslation();
  const { token } = useParams<{ token: string }>();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [emailSent, setEmailSent] = useState(false);
  const register = useAuthStore((s) => s.register);
  const navigate = useNavigate();

  const { data: invite } = useQuery({
    queryKey: ["invite", token],
    queryFn: () => axios.get<{ email: string }>(`${API_URL}/auth/invite/${token}`).then(r => r.data),
    enabled: !!token,
    retry: false,
  });
  const emailLocked = !!invite?.email;
  const effectiveEmail = emailLocked ? invite.email : email;

  const handleRequestRegistration = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      await axios.post(`${API_URL}/auth/request-registration`, { email: email.trim() });
      setEmailSent(true);
    } catch (err) {
      setError(authErrorMessage(err, t("auth.registrationRequestFailed")));
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError(t("auth.nameRequired"));
      return;
    }
    if (password.length < 8) {
      setError(t("auth.passwordTooShort"));
      return;
    }
    if (password !== confirmPassword) {
      setError(t("auth.passwordsNoMatch"));
      return;
    }
    setLoading(true);
    // Registration signs the account in and lands on the account home at
    // /dashboard. Nothing asks for a
    // second sign-in, and the email link works in any tab.
    try {
      await register(token!, trimmedName, effectiveEmail, password);
      navigate("/dashboard", { replace: true });
    } catch (err) {
      setError(authErrorMessage(err, t("auth.registrationFailed")));
    } finally {
      setLoading(false);
    }
  };

  if (emailSent) {
    return <InboxPage email={email.trim()} body={t("auth.registrationEmailSent")} onOtherAddress={() => setEmailSent(false)} />;
  }

  return (
    <EntryFrame
      scene="welcome"
      title={t("auth.createYourAccount")}
      intro={t(token ? "auth.joinDescription" : "auth.registerDescription")}
      ways={
        <>
          <EntryWay ask={t("auth.haveAccount")}>
            <EntryLink to="/login">{t("auth.signIn")}</EntryLink>
          </EntryWay>
          <EntryWay ask={t("auth.playing")}>
            <EntryLink to="/join">{t("auth.haveTeamCode")}</EntryLink>
          </EntryWay>
        </>
      }
    >
      {token ? (
        <form onSubmit={handleRegister} className="flex flex-col gap-4">
          <EntryField id="name" label={t("auth.fullName")} value={name} onChange={(e) => setName(e.target.value)} required autoComplete="name" />
          <EntryField id="email" type="email" label={t("auth.email")} value={effectiveEmail} onChange={(e) => setEmail(e.target.value)} required disabled={emailLocked} autoComplete="username" className={emailLocked ? "bg-muted" : ""} />
          <EntryField id="password" type="password" label={t("auth.password")} hint={t("auth.passwordHint")} value={password} onChange={(e) => setPassword(e.target.value)} required minLength={8} autoComplete="new-password" />
          <EntryField id="confirm" type="password" label={t("auth.confirmPassword")} value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} required autoComplete="new-password" />
          {error && <Alert>{error}</Alert>}
          <Button type="submit" size="lg" className="h-12 text-base" disabled={loading}>
            {loading ? t("auth.creatingAccount") : t("auth.createAccount")}
          </Button>
        </form>
      ) : (
        <form onSubmit={handleRequestRegistration} className="flex flex-col gap-4">
          <EntryField id="email" type="email" label={t("auth.email")} value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" />
          {error && <Alert>{error}</Alert>}
          <Button type="submit" size="lg" className="h-12 text-base" disabled={loading}>
            {loading ? t("common.sending") : t("auth.sendRegistrationLink")}
          </Button>
        </form>
      )}
    </EntryFrame>
  );
}
