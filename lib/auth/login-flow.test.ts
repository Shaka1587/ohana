import { describe, expect, it } from "vitest";
import {
  MESSAGES,
  isTechnicalFailure,
  normalizeEmail,
  normalizeOtp,
  stateAfterFailedSignIn,
  stateAfterSendCode,
} from "./login-flow";

describe("normalizeEmail", () => {
  it("trimmt und macht klein", () => {
    expect(normalizeEmail("  Test-A@Example.com ")).toBe("test-a@example.com");
  });
  it.each([undefined, 1, "", "kein-at", "a@b", "a b@example.com", `${"a".repeat(250)}@example.com`])(
    "%j ist ungültig",
    (raw) => {
      expect(normalizeEmail(raw)).toBeNull();
    },
  );
});

describe("normalizeOtp", () => {
  it("entfernt Leerzeichen", () => {
    expect(normalizeOtp(" 123 456 ")).toBe("123456");
  });
  it.each([undefined, "", "12", "12345678901234", "12-34-56", "<script>"])("%j ist ungültig", (raw) => {
    expect(normalizeOtp(raw)).toBeNull();
  });
});

describe("Code anfordern verrät nicht, ob die Adresse existiert", () => {
  it("Erfolg und fachliche Fehler führen zur selben Antwort", () => {
    const known = stateAfterSendCode("test-a@example.com", null);
    const unknown = stateAfterSendCode("unbekannt@example.com", null);
    const rejected = stateAfterSendCode("unbekannt@example.com", { code: "USER_NOT_FOUND", status: 400 });
    expect(known).toEqual({ step: "code", email: "test-a@example.com", message: MESSAGES.codeSent });
    expect(unknown).toEqual({ step: "code", email: "unbekannt@example.com", message: MESSAGES.codeSent });
    expect(rejected).toEqual(unknown);
  });

  it("technische Störungen werden gemeldet", () => {
    for (const error of [{ code: "NETWORK_TIMEOUT" }, { code: "INTERNAL_ERROR" }, { status: 429 }, { status: 503 }]) {
      expect(isTechnicalFailure(error)).toBe(true);
      expect(stateAfterSendCode("x@example.com", error)).toEqual({ step: "email", message: MESSAGES.tryLater });
    }
  });

  it("falscher Code → neutrale Meldung, Adresse bleibt für den nächsten Versuch", () => {
    expect(stateAfterFailedSignIn("x@example.com", { code: "INVALID_OTP", status: 400 })).toEqual({
      step: "code",
      email: "x@example.com",
      message: MESSAGES.invalidCode,
    });
  });
});
