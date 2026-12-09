"use client";

import { useT } from "@/frontend/components/i18n-provider";

/** The start screen's heading, in the chosen language. */
export function HomeHeading() {
  const t = useT();
  return (
    <>
      <h1 className="text-4xl tracking-tight md:text-5xl">
        {t("home.title1")} <span className="font-semibold">{t("home.title2")}</span>
      </h1>
      <p className="mt-3 max-w-lg text-sm text-muted-foreground">{t("home.subtitle")}</p>
    </>
  );
}
