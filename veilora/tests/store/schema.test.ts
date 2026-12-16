import { describe, expect, it } from "vitest";
import { seedState, parsePersisted, serializeState, validateState, STORAGE_KEY, SCHEMA_VERSION } from "../../lib/store/schema";

describe("workspace persistence schema v2", () => {
  it("round-trips a valid state through the versioned envelope", () => {
    const s = seedState();
    s.org = { ...s.org, name: "Roundtrip Org" };
    s.personaId = "m2";
    const raw = serializeState(s);
    expect(JSON.parse(raw).v).toBe(SCHEMA_VERSION);
    const parsed = parsePersisted(raw);
    expect(parsed).not.toBeNull();
    expect(parsed!.org.name).toBe("Roundtrip Org");
    expect(parsed!.personaId).toBe("m2");
    expect(parsed!.members.length).toBe(s.members.length);
    expect(STORAGE_KEY).toBe("veilora.workspace.v2");
  });

  it("returns null for legacy v1, malformed JSON, and wrong shapes instead of throwing", () => {
    const s = seedState();
    expect(parsePersisted(JSON.stringify({ v: 1, state: s }))).toBeNull();
    expect(parsePersisted("{not json")).toBeNull();
    expect(parsePersisted(JSON.stringify({ v: 2, state: { org: { name: "x" } } }))).toBeNull();
    expect(parsePersisted(null)).toBeNull();
    expect(parsePersisted("")).toBeNull();
  });

  it("validates and repairs a minimal state missing optional new fields", () => {
    const s = seedState() as unknown as Record<string, unknown>;
    delete s.delegations;
    delete s.emergencyPaused;
    const repaired = validateState(s);
    expect(repaired).not.toBeNull();
    expect(repaired!.delegations).toEqual([]);
    expect(repaired!.emergencyPaused).toBe(false);
  });

  it("falls back to the default persona when the persisted persona no longer exists", () => {
    const s = seedState();
    s.personaId = "ghost";
    const raw = JSON.stringify({ v: SCHEMA_VERSION, state: s });
    const parsed = parsePersisted(raw);
    expect(parsed!.personaId).toBe("m1");
  });

  it("rejects non-boolean emergencyPaused and non-array delegations", () => {
    const s = seedState();
    expect(validateState({ ...s, emergencyPaused: "yes" })).toBeNull();
    expect(validateState({ ...s, delegations: "bad" })).toBeNull();
  });
});
