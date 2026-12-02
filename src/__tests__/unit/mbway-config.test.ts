import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("MB WAY provider configuration", () => {
  it("does not report live payments as configured without an explicit provider URL", async () => {
    vi.stubEnv("MBWAY_SANDBOX", "false");
    vi.stubEnv("MBWAY_API_URL", "");
    vi.stubEnv("MBWAY_API_KEY", "test-api-key");
    vi.stubEnv("MBWAY_ENTITY_CODE", "test-entity");
    vi.stubEnv("MBWAY_ENTITY_PHONE", "+351912345678");

    const { isMbwayConfigured } = await import("@/lib/mbway");
    expect(isMbwayConfigured()).toBe(false);
  });

  it("rejects live provider endpoints that would expose credentials over HTTP", async () => {
    vi.stubEnv("MBWAY_SANDBOX", "false");
    vi.stubEnv("MBWAY_API_URL", "http://payments.provider.test/v1");
    vi.stubEnv("MBWAY_API_KEY", "test-api-key");
    vi.stubEnv("MBWAY_ENTITY_CODE", "test-entity");
    vi.stubEnv("MBWAY_ENTITY_PHONE", "+351912345678");

    const { isMbwayConfigured } = await import("@/lib/mbway");
    expect(isMbwayConfigured()).toBe(false);
  });

  it("accepts an explicit HTTPS endpoint without URL credentials or query parameters", async () => {
    vi.stubEnv("MBWAY_SANDBOX", "false");
    vi.stubEnv("MBWAY_API_URL", "https://payments.provider.test/v1");
    vi.stubEnv("MBWAY_API_KEY", "test-api-key");
    vi.stubEnv("MBWAY_ENTITY_CODE", "test-entity");
    vi.stubEnv("MBWAY_ENTITY_PHONE", "+351912345678");

    const { isMbwayConfigured } = await import("@/lib/mbway");
    expect(isMbwayConfigured()).toBe(true);
  });

  it("allows sandbox simulation without live provider credentials", async () => {
    vi.stubEnv("MBWAY_SANDBOX", "true");
    vi.stubEnv("MBWAY_API_URL", "");
    vi.stubEnv("MBWAY_API_KEY", "");
    vi.stubEnv("MBWAY_ENTITY_CODE", "");

    const { isMbwayConfigured } = await import("@/lib/mbway");
    expect(isMbwayConfigured()).toBe(true);
  });
});
