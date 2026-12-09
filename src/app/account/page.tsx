import { AppShell } from "@/frontend/components/markavi/app-shell";
import { serverT } from "@/backend/i18n/server";
import { AccountView } from "@/frontend/components/markavi/account-view";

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
