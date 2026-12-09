import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { Suspense } from "react";
import { LanguageRoot } from "@/frontend/components/language-root";
import { DotGridBackground } from "@/frontend/components/markavi/dot-grid-background";
import { THEME_SCRIPT } from "@/frontend/lib/theme";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Markavi",
  description: "Market research for founders: verified competitors, first-hand prices and the leaders' own filings, every fact linked to its source.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" suppressHydrationWarning className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <head>
        {/* Light, dark or the device's setting (theme.ts), applied before the page paints. */}
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="markavi-bg flex min-h-full flex-col font-sans text-foreground">
        {/* A calm grid of faint coral dots behind every page, lit around the pointer. */}
        <DotGridBackground />
        {/* The language is read from the request's cookie, so it streams in with the page. */}
        <Suspense fallback={null}>
          <LanguageRoot>{children}</LanguageRoot>
        </Suspense>
      </body>
    </html>
  );
}
