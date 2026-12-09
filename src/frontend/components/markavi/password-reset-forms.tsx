"use client";

import { Compass } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { useT } from "@/frontend/components/i18n-provider";
import { LanguageSwitch } from "@/frontend/components/markavi/language-switch";
import { Button } from "@/frontend/components/ui/button";
import { Input } from "@/frontend/components/ui/input";
import { Label } from "@/frontend/components/ui/label";
import { api, ApiError } from "@/frontend/lib/client/api";
import { browserLanguage, translateServerMessage } from "@/backend/i18n/server-messages";

function Frame({ title, children }: { title: string; children: React.ReactNode }) {
  const t = useT();
  return (
    <div className="w-full max-w-sm">
      <div className="mb-6 flex items-center justify-center gap-2 text-lg font-semibold">
        <Compass className="size-5" aria-hidden="true" /> Markavi
        <LanguageSwitch className="ml-auto" />
      </div>
      <div className="grid gap-3 surface-card p-5">
        <h1 className="font-medium">{title}</h1>
        {children}
      </div>
      <p className="mt-4 text-center text-sm">
        <Link href="/sign-in" className="text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
          {t("reset.back")}
        </Link>
      </p>
    </div>
  );
}

function Problems({ items }: { items: string[] }) {
  if (!items.length) return null;
  return (
    <ul role="alert" className="space-y-1 text-sm text-destructive">
      {items.map((p) => (
        <li key={p}>{p}</li>
      ))}
    </ul>
  );
}

const messages = (error: unknown) => (error instanceof ApiError && error.problems.length ? error.problems : [(error as Error).message]);

export function ForgotPasswordForm() {
  const t = useT();
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState<string | null>(null);
  const [problems, setProblems] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setProblems([]);
    try {
      setSent(translateServerMessage((await api.forgotPassword(email)).message, browserLanguage()));
    } catch (error) {
      setProblems(messages(error));
    }
    setBusy(false);
  }

  return (
    <Frame title={t("reset.forgotTitle")}>
      {sent ? (
        <p role="status" className="text-sm text-muted-foreground">
          {sent} {t("reset.sent")}
        </p>
      ) : (
        <form onSubmit={submit} className="grid gap-3">
          <p className="text-sm text-muted-foreground">{t("reset.forgotIntro")}</p>
          <div className="grid gap-1.5">
            <Label htmlFor="email" className="text-xs text-muted-foreground">{t("common.email")}</Label>
            <Input id="email" type="email" autoComplete="email" required maxLength={200} value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <Problems items={problems} />
          <Button type="submit" disabled={busy}>
            {busy ? t("common.oneMoment") : t("reset.send")}
          </Button>
        </form>
      )}
    </Frame>
  );
}

export function ResetPasswordForm() {
  const t = useT();
  const params = useSearchParams();
  const [token] = useState(() => params.get("token") ?? "");
  const [password, setPassword] = useState("");
  const [problems, setProblems] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    // Take the token out of the address bar, so it is not kept in history or shown on screen.
    if (token) window.history.replaceState(null, "", "/reset-password");
  }, [token]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setProblems([]);
    try {
      await api.resetPassword(token, password);
      window.location.replace("/"); // a full load with the new session
    } catch (error) {
      setProblems(messages(error));
      setBusy(false);
    }
  }

  if (!token) {
    return (
      <Frame title={t("reset.title")}>
        <p className="text-sm text-muted-foreground">
          {t("reset.needsLink")}{" "}
          <Link href="/forgot-password" className="underline underline-offset-4">
            {t("reset.askNew")}
          </Link>
        </p>
      </Frame>
    );
  }

  return (
    <Frame title={t("reset.title")}>
      <form onSubmit={submit} className="grid gap-3">
        <div className="grid gap-1.5">
          <Label htmlFor="new-password" className="text-xs text-muted-foreground">{t("reset.newPassword")}</Label>
          <Input id="new-password" type="password" autoComplete="new-password" required minLength={12} maxLength={200} value={password} onChange={(e) => setPassword(e.target.value)} />
          <span className="text-xs text-muted-foreground">{t("reset.signsOut")}</span>
        </div>
        <Problems items={problems} />
        {problems.some((p) => p.includes("not valid any more") || p === t("srv.resetInvalid")) && (
          <Link href="/forgot-password" className="text-sm underline underline-offset-4">
            {t("reset.askNew")}
          </Link>
        )}
        <Button type="submit" disabled={busy}>
          {busy ? t("common.oneMoment") : t("reset.saveAndSignIn")}
        </Button>
      </form>
    </Frame>
  );
}
