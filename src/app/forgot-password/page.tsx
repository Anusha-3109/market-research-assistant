import { ForgotPasswordForm } from "@/components/markavi/password-reset-forms";

export const metadata = { title: "Forgot password · Markavi" };

export default function ForgotPasswordPage() {
  return (
    <div className="flex flex-1 items-start justify-center px-4 pt-16 md:pt-24">
      <ForgotPasswordForm />
    </div>
  );
}
