import { Suspense } from "react";
import { SignInForm } from "@/components/markavi/sign-in-form";

export const metadata = { title: "Sign in · Markavi" };

export default function SignInPage() {
  return (
    <div className="flex flex-1 items-start justify-center px-4 pt-16 md:pt-24">
      <Suspense>
        <SignInForm />
      </Suspense>
    </div>
  );
}
