"use client";

/** Last-resort boundary (root layout itself failed). Must render its own html/body. */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body>
        <main role="alert" aria-live="assertive" style={{ padding: "3rem 1.5rem", fontFamily: "system-ui, sans-serif" }}>
          <h1>VEILORA is unavailable</h1>
          <p>The application failed to start. Please retry, or check status if the problem persists.</p>
          {error.digest ? <p>Reference: {error.digest}</p> : null}
          <button type="button" onClick={reset} autoFocus>
            Try again
          </button>
        </main>
      </body>
    </html>
  );
}
