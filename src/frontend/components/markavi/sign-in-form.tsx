"use client";

import { Compass } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { useT } from "@/frontend/components/i18n-provider";
import { LanguageSwitch } from "@/frontend/components/markavi/language-switch";
import { Button } from "@/frontend/components/ui/button";
import { Input } from "@/frontend/components/ui/input";
import { Label } from "@/frontend/components/ui/label";
import { api, ApiError } from "@/frontend/lib/client/api";
import { cn } from "@/frontend/lib/utils";

type Tab = "sign_in" | "sign_up";

/** Only a path inside this app, so a link cannot send you to another site after signing in. */
function safeNext(raw: string | null): string {
  return raw && raw.startsWith("/") && !raw.startsWith("//") && !raw.startsWith("/\\") ? raw : "/";
}

export function SignInForm() {
  const t = useT();
  const next = safeNext(useSearchParams().get("next"));
  const [tab, setTab] = useState<Tab>("sign_in");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [invite, setInvite] = useState("");
  const [problems, setProblems] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setProblems([]);
    try {
      if (tab === "sign_in") await api.signIn(email, password);
      else await api.signUp(email, password, invite);
      window.location.assign(next); // a full load, so every page sees the new session
    } catch (error) {
      setProblems(error instanceof ApiError && error.problems.length ? error.problems : [(error as Error).message]);
      setBusy(false);
    }
  }

  return (
    <div className="w-full max-w-sm">
      <div className="mb-6 flex items-center justify-center gap-2 text-lg font-semibold">
        <Compass className="size-5" aria-hidden="true" /> Markavi
        <LanguageSwitch className="ml-auto" />
      </div>
      <div role="tablist" aria-label={t("auth.tabs")} className="mb-4 grid grid-cols-2 gap-1 rounded-lg border bg-card p-1">
        {(
          [
            ["sign_in", t("auth.signIn")],
            ["sign_up", t("auth.createAccount")],
          ] as [Tab, string][]
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            onClick={() => {
              setTab(key);
              setProblems([]);
            }}
            className={cn("rounded-md px-3 py-1.5 text-sm transition-colors", tab === key ? "pill-on" : "text-muted-foreground hover:text-foreground")}
          >
            {label}
          </button>
        ))}
      </div>
      <form onSubmit={submit} className="grid gap-3 surface-card p-5">
        <div className="grid gap-1.5">
          <Label htmlFor="email" className="text-xs text-muted-foreground">{t("common.email")}</Label>
          <Input id="email" type="email" autoComplete="email" required value={email} maxLength={200} onChange={(e) => setEmail(e.target.value)} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="password" className="text-xs text-muted-foreground">{t("common.password")}</Label>
          <Input
            id="password"
            type="password"
            autoComplete={tab === "sign_in" ? "current-password" : "new-password"}
            required
            minLength={tab === "sign_up" ? 12 : undefined}
            maxLength={200}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          {tab === "sign_up" && <span className="text-xs text-muted-foreground">{t("auth.passwordHint")}</span>}
          {tab === "sign_in" && (
            <Link href="/forgot-password" className="w-fit text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
              {t("auth.forgot")}
            </Link>
          )}
        </div>
        {tab === "sign_up" && (
          <div className="grid gap-1.5">
            <Label htmlFor="invite" className="text-xs text-muted-foreground">{t("auth.inviteCode")}</Label>
            <Input id="invite" autoComplete="off" value={invite} maxLength={200} onChange={(e) => setInvite(e.target.value)} />
            <span className="text-xs text-muted-foreground">{t("auth.inviteHint")}</span>
          </div>
        )}
        {problems.length > 0 && (
          <ul role="alert" className="space-y-1 text-sm text-destructive">
            {problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        )}
        <Button type="submit" disabled={busy} className="mt-1">
          {busy ? t("common.oneMoment") : tab === "sign_in" ? t("auth.signIn") : t("auth.createAccount")}
        </Button>
      </form>
    </div>
  );
}
