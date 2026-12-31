import { describe, expect, it } from "vitest";
import { REQUIREMENTS } from "@/lib/copy";
import { osesFor } from "@/lib/site";

describe("install requirements", () => {
  it("names the Linux packages a release ships", () => {
    const linux = REQUIREMENTS.find((line) => line.startsWith("Linux:"));
    expect(linux).toMatch(/AppImage/);
    expect(linux).toMatch(/\.deb/);
    expect(linux).toMatch(/\.rpm/);
    expect(linux).not.toMatch(/from source/);
  });

  it("agrees with the Linux tab, which starts from the AppImage", () => {
    const linux = osesFor("0.23.11").find((os) => os.id === "linux");
    expect(linux?.steps.some((step) => step.text.includes("AppImage"))).toBe(true);
  });
});
