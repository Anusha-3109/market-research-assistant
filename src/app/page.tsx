import { AppShell } from "@/components/markavi/app-shell";
import { HomeHeading } from "@/components/markavi/home-heading";
import { StartForm } from "@/components/markavi/start-form";

export default function Home() {
  return (
    <AppShell>
      <div className="flex flex-col items-center pt-8 text-center md:pt-16">
        <HomeHeading />
        <div className="mt-8 w-full text-left">
          <div className="flex justify-center">
            <StartForm />
          </div>
        </div>
      </div>
    </AppShell>
  );
}
