import Link from "next/link";
import type { ReactNode } from "react";
import { appName } from "../lib/brand";
import type { Group } from "../lib/model";
import { familyName } from "../lib/view";

type Tab = "termine" | "kasse" | "verlauf" | "verwaltung";

/** Rahmen aller Seiten: Kopf mit Welle, Inhalt, Leiste unten. */
export function Shell({ g, tab, title, back, children }: { g: Group; tab: Tab; title: ReactNode; back?: string; children: ReactNode }) {
  const tabs: { id: Tab; href: string; label: string; icon: ReactNode }[] = [
    { id: "termine", href: "/", label: "Termine", icon: <path d="M4 7h16v13H4zM4 11h16M8 4v4M16 4v4" /> },
    { id: "kasse", href: "/kasse", label: "Kasse", icon: <path d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM15 9.2A4 4 0 1 0 15 14.8M7.5 11h5M7.5 13h5" /> },
    { id: "verlauf", href: "/verlauf", label: "Verlauf", icon: <path d="M12 7v5l3 2M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z" /> },
    ...(g.me.isAdmin
      ? [{ id: "verwaltung" as const, href: "/verwaltung", label: "Familien", icon: <path d="M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM3 20c0-3.3 2.7-6 6-6s6 2.7 6 6M16 5.5a3 3 0 0 1 0 5M17.5 14.5c2 .8 3.5 2.9 3.5 5.5" /> }]
      : []),
  ];
  return (
    <>
      <header className="top">
        <div className="top-row">
          <Link href="/" className="brand">
            {appName()}
          </Link>
          <span className="who">
            {g.me.name} · {familyName(g, g.me.familyId)}
          </span>
        </div>
        {back ? (
          <Link href={back} className="back">
            ‹ Zurück
          </Link>
        ) : null}
        <h1>{title}</h1>
        <svg className="wave" viewBox="0 0 400 24" preserveAspectRatio="none" aria-hidden="true">
          <path d="M0 12c50-14 100-14 150 0s100 14 150 0 70-12 100-6v18H0z" />
        </svg>
      </header>
      <main>{children}</main>
      <nav className="tabs" aria-label="Bereiche">
        {tabs.map((t) => (
          <Link key={t.id} href={t.href} aria-current={t.id === tab ? "page" : undefined}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              {t.icon}
            </svg>
            {t.label}
          </Link>
        ))}
      </nav>
    </>
  );
}
