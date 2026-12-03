import { AppShell } from "@/components/markavi/app-shell";
import { serverT } from "@/lib/i18n/server";
import { AccountView } from "@/components/markavi/account-view";

/** The tab's title in the page's language (from the cookie, like the rest of the page). */
export async function generateMetadata() {
  return { title: `${(await serverT())("nav.account")} · Markavi` };
}

export default function AccountPage() {
  return (
    <AppShell>
      <AccountView />
    </AppShell>
  );
}
