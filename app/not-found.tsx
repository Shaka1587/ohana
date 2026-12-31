import Link from "next/link";

export default function NotFound() {
  return (
    <main className="alone">
      <h1>Nicht gefunden</h1>
      <p>Das gibt es nicht oder nicht mehr.</p>
      <Link href="/" className="button primary">
        Zu den Terminen
      </Link>
    </main>
  );
}
