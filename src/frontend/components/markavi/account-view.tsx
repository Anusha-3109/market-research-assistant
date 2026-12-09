"use client";

import { LogOut } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useT } from "@/frontend/components/i18n-provider";
import { Button } from "@/frontend/components/ui/button";
import { Input } from "@/frontend/components/ui/input";
import { Label } from "@/frontend/components/ui/label";
import { api, ApiError, type AccountInfo } from "@/frontend/lib/client/api";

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
    <section className="surface-card p-5">
      <h2 className="mb-3 font-medium">{title}</h2>
      {children}
    </section>
  );
}

export function AccountView() {
  const t = useT();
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
  if (!info) return <p className="text-sm text-muted-foreground">{t("common.loading")}</p>;

  return (
    <div className="mx-auto grid max-w-xl gap-4">
      <h1 className="text-2xl font-semibold tracking-tight">{t("nav.account")}</h1>

      <Section title={t("account.you")}>
        <p className="text-sm">{info.user.email}</p>
        <p className="mt-1 text-sm text-muted-foreground">
          {t(info.sessions === 1 ? "account.devicesOne" : "account.devices", { n: info.sessions })}
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => signOut(false)}>
            <LogOut className="size-4" aria-hidden="true" /> {t("account.signOut")}
          </Button>
          <Button variant="outline" onClick={() => signOut(true)}>
            {t("account.signOutAll")}
          </Button>
        </div>
      </Section>

      <Section title={t("account.today")}>
        <dl className="grid grid-cols-2 gap-3 text-sm">
          <div>
            <dt className="text-muted-foreground">{t("account.runs")}</dt>
            <dd className="text-lg font-medium">
              {info.today.runs} <span className="text-sm font-normal text-muted-foreground">{t("account.of", { n: info.limits.runs })}</span>
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground">{t("account.cost")}</dt>
            <dd className="text-lg font-medium">
              ${info.today.costUsd.toFixed(2)} <span className="text-sm font-normal text-muted-foreground">{t("account.of", { n: `$${info.limits.costUsd.toFixed(2)}` })}</span>
            </dd>
          </div>
        </dl>
        <p className="mt-2 text-xs text-muted-foreground">{t("account.todayNote")}</p>
      </Section>

      <ChangePassword />
      <DeleteAccount />
    </div>
  );
}

function ChangePassword() {
  const t = useT();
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
    <Section title={t("account.changePassword")}>
      <form onSubmit={submit} className="grid gap-3">
        <div className="grid gap-1.5">
          <Label htmlFor="current" className="text-xs text-muted-foreground">{t("account.currentPassword")}</Label>
          <Input id="current" type="password" autoComplete="current-password" required value={current} onChange={(e) => setCurrent(e.target.value)} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="new" className="text-xs text-muted-foreground">{t("reset.newPassword")}</Label>
          <Input id="new" type="password" autoComplete="new-password" required minLength={12} value={next} onChange={(e) => setNext(e.target.value)} />
        </div>
        <Problems items={problems} />
        {done && <p role="status" className="text-sm text-muted-foreground">{t("account.passwordChanged")}</p>}
        <Button type="submit" variant="outline" disabled={busy} className="w-fit">
          {t("account.changePassword")}
        </Button>
      </form>
    </Section>
  );
}

function DeleteAccount() {
  const t = useT();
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
      setProblems(confirm !== "DELETE" ? [t("account.typeDeleteDot")] : messages(error));
      setBusy(false);
    }
  }

  return (
    <Section title={t("account.delete")}>
      <p className="mb-3 text-sm text-muted-foreground">
        {t("account.deleteNote")}
      </p>
      <form onSubmit={submit} className="grid gap-3">
        <div className="grid gap-1.5">
          <Label htmlFor="delete-password" className="text-xs text-muted-foreground">{t("common.password")}</Label>
          <Input id="delete-password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="delete-confirm" className="text-xs text-muted-foreground">{t("account.typeDelete")}</Label>
          <Input id="delete-confirm" autoComplete="off" required value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        </div>
        <Problems items={problems} />
        <Button type="submit" variant="destructive" disabled={busy || confirm !== "DELETE"} className="w-fit">
          {t("account.deleteMine")}
        </Button>
      </form>
    </Section>
  );
}
