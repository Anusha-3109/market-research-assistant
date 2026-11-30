import { AppShell } from "@/components/markavi/app-shell";
import { AccountView } from "@/components/markavi/account-view";

export const metadata = { title: "Account · Markavi" };

export default function AccountPage() {
  return (
    <AppShell>
      <AccountView />
    </AppShell>
  );
}
