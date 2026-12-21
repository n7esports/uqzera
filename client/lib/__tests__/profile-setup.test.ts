// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { useProfileStore } from "../../store/useProfileStore";
import { useSettingsStore } from "../../store/useSettingsStore";

describe("profile setup", () => {
  beforeEach(() => {
    window.localStorage.clear();
    useProfileStore.getState().resetProfile();
  });

  it("rejects empty or whitespace-only display names", () => {
    expect(useProfileStore.getState().completeSetup("")).toEqual({
      ok: false,
      error: "Please enter a display name.",
    });
    expect(useProfileStore.getState().completeSetup("   ")).toEqual({
      ok: false,
      error: "Please enter a display name.",
    });
    expect(useProfileStore.getState().setupComplete).toBe(false);
  });

  it("trims, clamps to 40 chars, marks setupComplete, and mirrors username", () => {
    const longName = `  ${"A".repeat(55)}  `;
    const result = useProfileStore.getState().completeSetup(longName);
    expect(result.ok).toBe(true);
    expect(useProfileStore.getState().setupComplete).toBe(true);
    expect(useProfileStore.getState().displayName).toBe("A".repeat(40));
    expect(useSettingsStore.getState().username).toBe("A".repeat(40));
  });

  it("resets setupComplete back to false on resetProfile", () => {
    useProfileStore.getState().completeSetup("Alice");
    expect(useProfileStore.getState().setupComplete).toBe(true);

    useProfileStore.getState().resetProfile();
    expect(useProfileStore.getState().setupComplete).toBe(false);
    expect(useProfileStore.getState().displayName).toBe("");
  });

  it("migrates legacy persisted non-Anonymous display names as setupComplete=true", () => {
    const migrate = useProfileStore.persist.getOptions().migrate;
    expect(typeof migrate).toBe("function");

    const migratedNamed = migrate?.(
      { displayName: "Tariq", bio: "hello", avatarDataUrl: null, updatedAt: 123 },
      1,
    ) as { displayName: string; setupComplete: boolean };
    expect(migratedNamed.setupComplete).toBe(true);
    expect(migratedNamed.displayName).toBe("Tariq");

    const migratedDefault = migrate?.(
      { displayName: "Anonymous", bio: "", avatarDataUrl: null, updatedAt: null },
      1,
    ) as { displayName: string; setupComplete: boolean };
    expect(migratedDefault.setupComplete).toBe(false);
    expect(migratedDefault.displayName).toBe("");
  });
});
