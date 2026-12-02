import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { Suspense } from "react";
import { LanguageRoot } from "@/components/language-root";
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

/** Follows the system's light or dark setting before the page paints. */
const THEME_SCRIPT = `try{var m=window.matchMedia('(prefers-color-scheme: dark)');var s=function(){document.documentElement.classList.toggle('dark',m.matches)};s();m.addEventListener('change',s)}catch(e){}`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" suppressHydrationWarning className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="markavi-bg flex min-h-full flex-col font-sans text-foreground">
        {/* The language is read from the request's cookie, so it streams in with the page. */}
        <Suspense fallback={null}>
          <LanguageRoot>{children}</LanguageRoot>
        </Suspense>
      </body>
    </html>
  );
}
