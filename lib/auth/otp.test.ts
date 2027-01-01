import { describe, expect, it, vi } from "vitest";
import { otpApi } from "./otp";

function fakeAuth() {
  const emailOtp = { sendVerificationOtp: vi.fn(async (_b: unknown) => ({ data: { success: true }, error: null })) };
  const signIn = {
    emailOtp: vi.fn(async (_b: unknown) => ({
      data: null,
      error: { message: "Invalid OTP", status: 400, statusText: "Bad Request", code: "INVALID_OTP" },
    })),
  };
  return { emailOtp, signIn };
}

describe("otpApi", () => {
  it("fordert einen Anmelde-Code an (type sign-in, nur die Mailadresse)", async () => {
    const auth = fakeAuth();
    expect(await otpApi(auth).sendSignInCode("test-a@example.com")).toEqual({ data: { success: true }, error: null });
    expect(auth.emailOtp.sendVerificationOtp).toHaveBeenCalledWith({ email: "test-a@example.com", type: "sign-in" });
  });

  it("meldet mit Code an und reicht Fehler in einheitlicher Form weiter", async () => {
    const auth = fakeAuth();
    expect(await otpApi(auth).signInWithCode("test-a@example.com", "123456")).toEqual({
      data: null,
      error: { message: "Invalid OTP", status: 400, code: "INVALID_OTP" },
    });
    expect(auth.signIn.emailOtp).toHaveBeenCalledWith({ email: "test-a@example.com", otp: "123456" });
  });

  it("fehlt eine Methode im SDK, schlägt der Aufbau laut fehl", () => {
    expect(() => otpApi({ signIn: {} })).toThrow("emailOtp.sendVerificationOtp fehlt");
    expect(() => otpApi({ emailOtp: { sendVerificationOtp: async () => ({}) }, signIn: {} })).toThrow(
      "signIn.emailOtp fehlt",
    );
    expect(() => otpApi(null)).toThrow();
  });
});
