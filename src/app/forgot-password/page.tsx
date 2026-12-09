import { ForgotPasswordForm } from "@/frontend/components/markavi/password-reset-forms";
import { serverT } from "@/backend/i18n/server";

/** The tab's title in the page's language (from the cookie, like the rest of the page). */
export async function generateMetadata() {
  return { title: `${(await serverT())("reset.forgotTitle")} · Markavi` };
}

export default function ForgotPasswordPage() {
  return (
    <div className="flex flex-1 items-start justify-center px-4 pt-16 md:pt-24">
      <ForgotPasswordForm />
    </div>
  );
}
