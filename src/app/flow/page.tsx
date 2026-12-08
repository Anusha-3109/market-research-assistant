import { AppShell } from "@/components/markavi/app-shell";
import { FlowPreview } from "@/components/markavi/flow-preview";
import { requestLanguage } from "@/lib/i18n/server";
import { translator } from "@/lib/i18n/translate";

/** The Flow page: the diagram of each workflow, with the walk-through. How it works is on the front page. */
export default async function FlowPage() {
  const t = translator(await requestLanguage());
  return (
    <AppShell>
      <section className="space-y-4 pb-12 pt-4">
        <h1 className="text-xl font-medium">{t("nav.flow")}</h1>
        <p className="text-sm text-muted-foreground">{t("flow.intro")}</p>
        <FlowPreview />
      </section>
    </AppShell>
  );
}
