import { describe, expect, it, vi } from "vitest";
import type { AuthCallResult, OtpAuthApi } from "./otp";
import { MESSAGES, stateAfterSendCode } from "./login-flow";
import { requestCode, signInWithCode } from "./login-steps";

// Synthetische Testwerte.
const EMAIL = "test-a@example.com";
const OTP = "482913";

function fakeApi(send: AuthCallResult, signIn: AuthCallResult): OtpAuthApi {
  return { sendSignInCode: vi.fn(async () => send), signInWithCode: vi.fn(async () => signIn) };
}

const OK: AuthCallResult = { data: { success: true }, error: null };

function allLogged(log: ReturnType<typeof vi.fn>): string {
  return log.mock.calls.map((args) => args.map(String).join(" ")).join("\n");
}

describe("Code anfordern", () => {
  it("Erfolg → keine Logzeile", async () => {
    const log = vi.fn();
    expect(await requestCode(fakeApi(OK, OK), EMAIL, log)).toEqual(stateAfterSendCode(EMAIL, null));
    expect(log).not.toHaveBeenCalled();
  });

  it("403 INVALID_ORIGIN → genau eine Logzeile mit Schritt, Code, Status; Meldung wie bei Erfolg", async () => {
    const log = vi.fn();
    const failure: AuthCallResult = {
      data: null,
      error: { code: "INVALID_ORIGIN", status: 403, message: `Invalid origin for ${EMAIL}` },
    };
    const state = await requestCode(fakeApi(failure, OK), EMAIL, log);

    expect(state).toEqual(await requestCode(fakeApi(OK, OK), EMAIL, vi.fn()));
    expect(state).toEqual({ step: "code", email: EMAIL, message: MESSAGES.codeSent });
    expect(log).toHaveBeenCalledTimes(1);
    const line = allLogged(log);
    expect(line.split("\n")).toHaveLength(1);
    expect(line).toContain("send-code");
    expect(line).toContain("INVALID_ORIGIN");
    expect(line).toContain("403");
    expect(line).not.toContain(EMAIL);
    expect(line).not.toContain("test-a");
    expect(line).not.toContain("example.com");
  });

  it("schreibt standardmäßig über console.error", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    await requestCode(fakeApi({ data: null, error: { code: "INVALID_ORIGIN", status: 403 } }, OK), EMAIL);
    expect(errors).toHaveBeenCalledTimes(1);
    expect(allLogged(errors as unknown as ReturnType<typeof vi.fn>)).not.toContain(EMAIL);
    errors.mockRestore();
  });
});

describe("Mit Code anmelden", () => {
  it("Erfolg → null (Aufrufer leitet weiter), keine Logzeile", async () => {
    const log = vi.fn();
    expect(await signInWithCode(fakeApi(OK, OK), EMAIL, OTP, log)).toBeNull();
    expect(log).not.toHaveBeenCalled();
  });

  it("falscher Code → eine Logzeile ohne Mailadresse und ohne Code; Meldung unverändert", async () => {
    const log = vi.fn();
    const failure: AuthCallResult = {
      data: null,
      error: { code: "INVALID_OTP", status: 400, message: `OTP ${OTP} invalid for ${EMAIL}` },
    };
    const state = await signInWithCode(fakeApi(OK, failure), EMAIL, OTP, log);

    expect(state).toEqual({ step: "code", email: EMAIL, message: MESSAGES.invalidCode });
    expect(log).toHaveBeenCalledTimes(1);
    const line = allLogged(log);
    expect(line).toContain("sign-in");
    expect(line).toContain("INVALID_OTP");
    expect(line).toContain("400");
    expect(line).not.toContain(EMAIL);
    expect(line).not.toContain("example.com");
    expect(line).not.toContain(OTP);
  });
});
