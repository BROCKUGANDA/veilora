/** Workspace loading state (announced to assistive tech, respects reduced motion via globals). */
export default function Loading() {
  return (
    <div role="status" aria-live="polite" aria-busy="true" style={{ padding: "2rem 1rem" }}>
      <p>Loading workspace…</p>
    </div>
  );
}
