import { Suspense } from "react";
import { ResetPasswordForm } from "@/components/markavi/password-reset-forms";

// The address holds the reset token: never send it to another site as the referrer.
export const metadata = { title: "Set a new password · Markavi", referrer: "no-referrer" as const };

export default function ResetPasswordPage() {
  return (
    <div className="flex flex-1 items-start justify-center px-4 pt-16 md:pt-24">
      <Suspense>
        <ResetPasswordForm />
      </Suspense>
    </div>
  );
}
