"use client";

export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <main className="alone">
      <h1>Kurze Flaute</h1>
      <p>Die Seite lädt gerade nicht. Versuch es gleich noch einmal.</p>
      <button className="primary" onClick={reset}>
        Neu laden
      </button>
    </main>
  );
}
