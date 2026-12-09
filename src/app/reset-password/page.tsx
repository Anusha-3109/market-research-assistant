import { Suspense } from "react";
import { serverT } from "@/backend/i18n/server";
import { ResetPasswordForm } from "@/frontend/components/markavi/password-reset-forms";

/**
 * The tab's title in the page's language (from the cookie, like the rest of the page).
 * The address holds the reset token: never send it to another site as the referrer.
 */
export async function generateMetadata() {
  return { title: `${(await serverT())("reset.title")} · Markavi`, referrer: "no-referrer" as const };
}

export default function ResetPasswordPage() {
  return (
    <div className="flex flex-1 items-start justify-center px-4 pt-16 md:pt-24">
      <Suspense>
        <ResetPasswordForm />
      </Suspense>
    </div>
  );
}
