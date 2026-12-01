"use client";

import { BarChart3, Compass, UserRound } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/", label: "Research", active: (p: string) => p === "/" || p.startsWith("/runs/") },
  { href: "/evaluation", label: "Evaluation", icon: BarChart3, active: (p: string) => p.startsWith("/evaluation") },
];

/** The bar across the top of every page: the name, Research and Evaluation, a new research run and the account. */
export function TopBar() {
  const pathname = usePathname() ?? "/";
  return (
    <header className="border-b bg-card/80 backdrop-blur">
      <nav aria-label="Main" className="mx-auto flex w-full max-w-6xl items-center gap-1 px-4 py-2.5 text-sm">
        <Link href="/" className="mr-2 flex items-center gap-2 font-semibold sm:mr-4">
          <Compass className="size-5" aria-hidden="true" />
          <span className="hidden sm:inline">Markavi</span>
        </Link>
        {LINKS.map(({ href, label, icon: Icon, active }) => {
          const current = active(pathname);
          return (
            <Link
              key={href}
              href={href}
              aria-current={current ? "page" : undefined}
              className={`flex items-center gap-1.5 rounded-md px-2.5 py-1.5 ${current ? "bg-muted font-medium text-foreground" : "text-muted-foreground hover:text-foreground"}`}
            >
              {Icon && <Icon className="size-4" aria-hidden="true" />}
              {label}
            </Link>
          );
        })}
        <span className="flex-1" />
        <Link href="/" className="hidden rounded-md border bg-card px-3 py-1.5 hover:bg-muted sm:block">
          + New research
        </Link>
        <Link
          href="/account"
          aria-label="Account"
          aria-current={pathname.startsWith("/account") ? "page" : undefined}
          className={`ml-1 rounded-md border p-1.5 hover:bg-muted ${pathname.startsWith("/account") ? "bg-muted text-foreground" : "bg-card text-muted-foreground"}`}
        >
          <UserRound className="size-4" aria-hidden="true" />
        </Link>
      </nav>
    </header>
  );
}
