"use client";

import { Compass, Eye } from "lucide-react";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { useI18n } from "@/frontend/components/i18n-provider";
import { PicturesAllowed } from "@/frontend/components/markavi/pictures-context";
import { ReportView, SourcesList } from "@/frontend/components/markavi/report-view";
import { AgeNotice } from "@/frontend/components/markavi/source-age";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/frontend/components/ui/tabs";
import { api } from "@/frontend/lib/client/api";
import { localeOf } from "@/backend/i18n/languages";
import type { Report } from "@/backend/report/schema";

export function SharePageClient() {
  const { token } = useParams<{ token: string }>();
  return <ShareView token={token} />;
}

/**
 * A report someone shared, read-only and without an account: the report and
 * its sources only. No pictures are loaded from outside pages, and nothing
 * here can change anything.
 */
export function ShareView({ token }: { token: string }) {
  const { t, language } = useI18n();
  const [data, setData] = useState<{ report: Report; expiresAt: string } | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    api
      .openShare(token)
      .then((d) => alive && setData(d))
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, [token]);

  const until = data ? new Date(data.expiresAt).toLocaleDateString(localeOf(language), { day: "numeric", month: "short", year: "numeric" }) : "";

  return (
    <div className="mx-auto w-full max-w-4xl flex-1 px-4 py-6">
      <header className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b pb-3">
        <span className="flex items-center gap-2 font-semibold">
          <Compass className="size-4" aria-hidden="true" /> Markavi
        </span>
        {data && (
          <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Eye className="size-3.5" aria-hidden="true" /> {t("share.banner", { date: until })}
          </span>
        )}
      </header>
      {failed ? (
        <p role="alert" className="text-sm text-muted-foreground">
          {t("share.notWorking")}
        </p>
      ) : !data ? (
        <p className="text-sm text-muted-foreground">{t("common.loading")}</p>
      ) : (
        <PicturesAllowed value={false}>
          <h1 className="mb-3 text-xl font-semibold">{data.report.title}</h1>
          <Tabs defaultValue="report">
            <TabsList>
              <TabsTrigger value="report">{t("run.tabReport")}</TabsTrigger>
              <TabsTrigger value="sources">{t("run.tabSources", { n: data.report.sources.length })}</TabsTrigger>
            </TabsList>
            <TabsContent value="report" className="surface-card px-5 py-2">
              <AgeNotice report={data.report} className="mt-3" />
              <ReportView report={data.report} />
            </TabsContent>
            <TabsContent value="sources" className="surface-card p-5">
              <SourcesList report={data.report} />
            </TabsContent>
          </Tabs>
        </PicturesAllowed>
      )}
    </div>
  );
}
