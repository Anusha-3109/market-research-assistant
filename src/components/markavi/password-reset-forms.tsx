"use client";

import { Compass } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api, ApiError } from "@/lib/client/api";

function Frame({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="w-full max-w-sm">
      <div className="mb-6 flex items-center justify-center gap-2 text-lg font-semibold">
        <Compass className="size-5" aria-hidden="true" /> Markavi
      </div>
      <div className="grid gap-3 rounded-xl border bg-card p-5 shadow-sm">
        <h1 className="font-medium">{title}</h1>
        {children}
      </div>
      <p className="mt-4 text-center text-sm">
        <Link href="/sign-in" className="text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
          Back to sign in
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
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState<string | null>(null);
  const [problems, setProblems] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setProblems([]);
    try {
      setSent((await api.forgotPassword(email)).message);
    } catch (error) {
      setProblems(messages(error));
    }
    setBusy(false);
  }

  return (
    <Frame title="Forgot your password?">
      {sent ? (
        <p role="status" className="text-sm text-muted-foreground">
          {sent} Check your spam folder if it does not arrive in a few minutes.
        </p>
      ) : (
        <form onSubmit={submit} className="grid gap-3">
          <p className="text-sm text-muted-foreground">Enter your email and we&apos;ll send you a link to set a new password.</p>
          <div className="grid gap-1.5">
            <Label htmlFor="email" className="text-xs text-muted-foreground">Email</Label>
            <Input id="email" type="email" autoComplete="email" required maxLength={200} value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <Problems items={problems} />
          <Button type="submit" disabled={busy}>
            {busy ? "One moment…" : "Send reset link"}
          </Button>
        </form>
      )}
    </Frame>
  );
}

export function ResetPasswordForm() {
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
      <Frame title="Set a new password">
        <p className="text-sm text-muted-foreground">
          This page needs the link from the reset email. <Link href="/forgot-password" className="underline underline-offset-4">Ask for a new link</Link>.
        </p>
      </Frame>
    );
  }

  return (
    <Frame title="Set a new password">
      <form onSubmit={submit} className="grid gap-3">
        <div className="grid gap-1.5">
          <Label htmlFor="new-password" className="text-xs text-muted-foreground">New password (at least 12 characters)</Label>
          <Input id="new-password" type="password" autoComplete="new-password" required minLength={12} maxLength={200} value={password} onChange={(e) => setPassword(e.target.value)} />
          <span className="text-xs text-muted-foreground">Saving signs you out on every other device.</span>
        </div>
        <Problems items={problems} />
        {problems.some((p) => p.includes("not valid any more")) && (
          <Link href="/forgot-password" className="text-sm underline underline-offset-4">
            Ask for a new link
          </Link>
        )}
        <Button type="submit" disabled={busy}>
          {busy ? "One moment…" : "Save and sign in"}
        </Button>
      </form>
    </Frame>
  );
}
