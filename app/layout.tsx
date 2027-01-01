import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { appName, appShortName } from "../lib/brand";
import "./globals.css";

// Jede Seite hängt an der Sitzung; nichts darf beim Bauen vorab erzeugt oder geteilt zwischengespeichert werden.
export const dynamic = "force-dynamic";

export const generateMetadata = (): Metadata => ({
  title: appName(),
  description: "Termine, Aufgaben und Kosten an einem Ort",
  robots: { index: false, follow: false },
  appleWebApp: { capable: true, title: appShortName(), statusBarStyle: "default" },
});

export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: "#0f4a48", colorScheme: "light dark" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="de">
      <body>{children}</body>
    </html>
  );
}
