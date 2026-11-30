"use client";

import { Compass } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api, ApiError } from "@/lib/client/api";
import { cn } from "@/lib/utils";

type Tab = "sign_in" | "sign_up";

/** Only a path inside this app, so a link cannot send you to another site after signing in. */
function safeNext(raw: string | null): string {
  return raw && raw.startsWith("/") && !raw.startsWith("//") && !raw.startsWith("/\\") ? raw : "/";
}

export function SignInForm() {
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
      </div>
      <div role="tablist" aria-label="Sign in or create an account" className="mb-4 grid grid-cols-2 gap-1 rounded-lg border bg-card p-1">
        {(
          [
            ["sign_in", "Sign in"],
            ["sign_up", "Create account"],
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
            className={cn("rounded-md px-3 py-1.5 text-sm transition-colors", tab === key ? "bg-muted font-medium" : "text-muted-foreground hover:text-foreground")}
          >
            {label}
          </button>
        ))}
      </div>
      <form onSubmit={submit} className="grid gap-3 rounded-xl border bg-card p-5 shadow-sm">
        <div className="grid gap-1.5">
          <Label htmlFor="email" className="text-xs text-muted-foreground">Email</Label>
          <Input id="email" type="email" autoComplete="email" required value={email} maxLength={200} onChange={(e) => setEmail(e.target.value)} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="password" className="text-xs text-muted-foreground">Password</Label>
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
          {tab === "sign_up" && <span className="text-xs text-muted-foreground">At least 12 characters. A few words together work well.</span>}
          {tab === "sign_in" && (
            <Link href="/forgot-password" className="w-fit text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
              Forgot password?
            </Link>
          )}
        </div>
        {tab === "sign_up" && (
          <div className="grid gap-1.5">
            <Label htmlFor="invite" className="text-xs text-muted-foreground">Invite code</Label>
            <Input id="invite" autoComplete="off" value={invite} maxLength={200} onChange={(e) => setInvite(e.target.value)} />
            <span className="text-xs text-muted-foreground">Ask the owner of this Markavi for a code. The very first account needs none.</span>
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
          {busy ? "One moment…" : tab === "sign_in" ? "Sign in" : "Create account"}
        </Button>
      </form>
    </div>
  );
}
