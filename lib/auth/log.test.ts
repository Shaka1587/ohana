import { describe, expect, it } from "vitest";
import { authFailureLine } from "./log";

describe("authFailureLine", () => {
  it("Schritt, Code und Status in einer Zeile", () => {
    expect(authFailureLine("send-code", { code: "INVALID_ORIGIN", status: 403 })).toBe(
      "[auth] send-code fehlgeschlagen: code=INVALID_ORIGIN status=403",
    );
  });

  it("fehlende Angaben werden als „-“ geschrieben", () => {
    expect(authFailureLine("sign-in", {})).toBe("[auth] sign-in fehlgeschlagen: code=- status=-");
  });

  it("Fehlercodes außerhalb des erwarteten Formats werden nicht übernommen (könnten Eingaben enthalten)", () => {
    const line = authFailureLine("sign-in", { code: "test-a@example.com 123456", status: 400 });
    expect(line).not.toContain("example.com");
    expect(line).not.toContain("123456");
    expect(line).toBe("[auth] sign-in fehlgeschlagen: code=UNERWARTET status=400");
  });

  it("enthält nie eine Zeilenumbruch", () => {
    expect(authFailureLine("send-code", { code: "A\nB", status: 500 })).not.toContain("\n");
  });
});
