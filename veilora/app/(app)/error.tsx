"use client";

/** Workspace error boundary: a failing module must not crash the whole shell. */
export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <section role="alert" aria-live="assertive" style={{ padding: "2rem 1rem" }}>
      <h2>This module failed to load</h2>
      <p>Your organization data is unaffected. Retry to reload the module.</p>
      {error.digest ? <p>Reference: {error.digest}</p> : null}
      <button type="button" onClick={reset} autoFocus>
        Retry module
      </button>
    </section>
  );
}
