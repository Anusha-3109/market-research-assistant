import { AppShell } from "@/components/markavi/app-shell";
import { AskChatLauncher } from "@/components/markavi/ask-chat-launcher";
import { HomeHeading } from "@/components/markavi/home-heading";
import { Suspense } from "react";
import { StartForm } from "@/components/markavi/start-form";

export default function Home() {
  return (
    <AppShell>
      <div className="flex flex-col items-center pt-8 text-center md:pt-16">
        <HomeHeading />
        <div className="mt-8 w-full text-left">
          <div className="flex justify-center">
            {/* The form reads ?example= from the address, which is only known at request time. */}
            <Suspense fallback={<div className="h-64 w-full max-w-xl" />}>
              <StartForm />
            </Suspense>
          </div>
        </div>
      </div>
      <AskChatLauncher />
    </AppShell>
  );
}
