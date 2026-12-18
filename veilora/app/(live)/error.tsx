"use client";

/** Live-mode error boundary: never implies a transaction settled. */
export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <section role="alert" aria-live="assertive" style={{ padding: "2rem 1rem" }}>
      <h2>Live view failed to load</h2>
      <p>Nothing was submitted by this error. Check your wallet connection and network, then retry.</p>
      {error.digest ? <p>Reference: {error.digest}</p> : null}
      <button type="button" onClick={reset} autoFocus>
        Retry
      </button>
    </section>
  );
}
