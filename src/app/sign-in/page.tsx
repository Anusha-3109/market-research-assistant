import { Suspense } from "react";
import { serverT } from "@/backend/i18n/server";
import { SignInForm } from "@/frontend/components/markavi/sign-in-form";

/** The tab's title in the page's language (from the cookie, like the rest of the page). */
export async function generateMetadata() {
  return { title: `${(await serverT())("auth.signIn")} · Markavi` };
}

export default function SignInPage() {
  return (
    <div className="flex flex-1 items-start justify-center px-4 pt-16 md:pt-24">
      <Suspense>
        <SignInForm />
      </Suspense>
    </div>
  );
}
