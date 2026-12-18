"use client";

/** Root error boundary: keeps the app shell alive when a route segment throws. */
export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main role="alert" aria-live="assertive" style={{ padding: "3rem 1.5rem", maxWidth: 640, margin: "0 auto" }}>
      <h1>Something went wrong</h1>
      <p>VEILORA hit an unexpected error rendering this view. No financial operation was executed by this failure.</p>
      {error.digest ? <p>Reference: {error.digest}</p> : null}
      <button type="button" onClick={reset} autoFocus>
        Try again
      </button>
    </main>
  );
}
