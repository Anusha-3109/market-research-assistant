"use client";

import { LogOut } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api, ApiError, type AccountInfo } from "@/lib/client/api";

function messages(error: unknown): string[] {
  return error instanceof ApiError && error.problems.length ? error.problems : [(error as Error).message];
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

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border bg-card p-5 shadow-sm">
      <h2 className="mb-3 font-medium">{title}</h2>
      {children}
    </section>
  );
}

export function AccountView() {
  const router = useRouter();
  const [info, setInfo] = useState<AccountInfo | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    api.account().then(setInfo, (error) => setLoadError((error as Error).message));
  }, []);

  async function signOut(everywhere: boolean) {
    await api.signOut(everywhere).catch(() => undefined);
    router.replace("/sign-in");
  }

  if (loadError) return <p role="alert" className="text-sm text-destructive">{loadError}</p>;
  if (!info) return <p className="text-sm text-muted-foreground">Loading…</p>;

  return (
    <div className="mx-auto grid max-w-xl gap-4">
      <h1 className="text-2xl font-semibold tracking-tight">Account</h1>

      <Section title="You">
        <p className="text-sm">{info.user.email}</p>
        <p className="mt-1 text-sm text-muted-foreground">
          Signed in on {info.sessions} {info.sessions === 1 ? "device" : "devices"}.
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => signOut(false)}>
            <LogOut className="size-4" aria-hidden="true" /> Sign out
          </Button>
          <Button variant="outline" onClick={() => signOut(true)}>
            Sign out on all devices
          </Button>
        </div>
      </Section>

      <Section title="Today's use">
        <dl className="grid grid-cols-2 gap-3 text-sm">
          <div>
            <dt className="text-muted-foreground">Research runs</dt>
            <dd className="text-lg font-medium">
              {info.today.runs} <span className="text-sm font-normal text-muted-foreground">of {info.limits.runs}</span>
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Model cost</dt>
            <dd className="text-lg font-medium">
              ${info.today.costUsd.toFixed(2)} <span className="text-sm font-normal text-muted-foreground">of ${info.limits.costUsd.toFixed(2)}</span>
            </dd>
          </div>
        </dl>
        <p className="mt-2 text-xs text-muted-foreground">Questions about a report count toward the cost. The limits start again at midnight (UTC).</p>
      </Section>

      <ChangePassword />
      <DeleteAccount />
    </div>
  );
}

function ChangePassword() {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [problems, setProblems] = useState<string[]>([]);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setProblems([]);
    setDone(false);
    try {
      await api.changePassword(current, next);
      setDone(true);
      setCurrent("");
      setNext("");
    } catch (error) {
      setProblems(messages(error));
    }
    setBusy(false);
  }

  return (
    <Section title="Change password">
      <form onSubmit={submit} className="grid gap-3">
        <div className="grid gap-1.5">
          <Label htmlFor="current" className="text-xs text-muted-foreground">Current password</Label>
          <Input id="current" type="password" autoComplete="current-password" required value={current} onChange={(e) => setCurrent(e.target.value)} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="new" className="text-xs text-muted-foreground">New password (at least 12 characters)</Label>
          <Input id="new" type="password" autoComplete="new-password" required minLength={12} value={next} onChange={(e) => setNext(e.target.value)} />
        </div>
        <Problems items={problems} />
        {done && <p role="status" className="text-sm text-muted-foreground">Password changed. Your other devices are signed out.</p>}
        <Button type="submit" variant="outline" disabled={busy} className="w-fit">
          Change password
        </Button>
      </form>
    </Section>
  );
}

function DeleteAccount() {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [problems, setProblems] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setProblems([]);
    try {
      await api.deleteAccount(password, confirm);
      router.replace("/sign-in");
    } catch (error) {
      setProblems(confirm !== "DELETE" ? ["Type DELETE to confirm."] : messages(error));
      setBusy(false);
    }
  }

  return (
    <Section title="Delete account">
      <p className="mb-3 text-sm text-muted-foreground">
        Deletes your account with all its reports, sources and questions. This cannot be undone.
      </p>
      <form onSubmit={submit} className="grid gap-3">
        <div className="grid gap-1.5">
          <Label htmlFor="delete-password" className="text-xs text-muted-foreground">Password</Label>
          <Input id="delete-password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="delete-confirm" className="text-xs text-muted-foreground">Type DELETE to confirm</Label>
          <Input id="delete-confirm" autoComplete="off" required value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        </div>
        <Problems items={problems} />
        <Button type="submit" variant="destructive" disabled={busy || confirm !== "DELETE"} className="w-fit">
          Delete my account
        </Button>
      </form>
    </Section>
  );
}
