import { describe, expect, it } from "vitest";
import { loadConfig, MissingSettingError, prepareTracing, requireSetting } from "@/backend/config";

describe("loadConfig", () => {
  it("fills in defaults when only the key is set", () => {
    const config = loadConfig({ OPENROUTER_API_KEY: "test-key" });
    expect(config.OPENROUTER_MODEL).toBe("openai/gpt-4.1-mini");
    expect(config.OPENROUTER_BASE_URL).toBe("https://openrouter.ai/api/v1");
    expect(config.DATABASE_URL).toBe("file:./data/markavi.db");
  });

  it("treats empty values as not set", () => {
    const config = loadConfig({ OPENROUTER_API_KEY: "  ", OPENROUTER_MODEL: "" });
    expect(config.OPENROUTER_API_KEY).toBeUndefined();
    expect(config.OPENROUTER_MODEL).toBe("openai/gpt-4.1-mini");
  });

  it("trims a value pasted with a line break (as a secret store may hand it over)", () => {
    const config = loadConfig({ OPENROUTER_API_KEY: "sk-test\r\n", DATABASE_AUTH_TOKEN: "eyJ.token\n", DATABASE_URL: " libsql://db.example.test \n" });
    expect(config.OPENROUTER_API_KEY).toBe("sk-test");
    expect(config.DATABASE_AUTH_TOKEN).toBe("eyJ.token");
    expect(config.DATABASE_URL).toBe("libsql://db.example.test");
  });

  it("rejects a base URL that is not a URL", () => {
    expect(() => loadConfig({ OPENROUTER_BASE_URL: "not a url" })).toThrow(/OPENROUTER_BASE_URL/);
  });
});

describe("requireSetting", () => {
  it("returns a value that is set", () => {
    const config = loadConfig({ OPENROUTER_API_KEY: "test-key" });
    expect(requireSetting(config, "OPENROUTER_API_KEY")).toBe("test-key");
  });

  it("names the missing key and what it is for", () => {
    const config = loadConfig({});
    expect(() => requireSetting(config, "OPENROUTER_API_KEY")).toThrow(MissingSettingError);
    expect(() => requireSetting(config, "OPENROUTER_API_KEY")).toThrow(
      /OPENROUTER_API_KEY is not set.*language model/,
    );
  });
});

describe("prepareTracing", () => {
  it("turns tracing on only with both the switch and a key", () => {
    const env: Record<string, string | undefined> = {};
    expect(prepareTracing(loadConfig({ LANGSMITH_TRACING: "true", LANGSMITH_API_KEY: "lsv2_test" }), env)).toBe(true);
    expect(env).toMatchObject({ LANGSMITH_TRACING: "true", LANGSMITH_PROJECT: "markavi-next" });
  });

  it("switches tracing off when the key is missing, instead of failing in the background", () => {
    const env: Record<string, string | undefined> = { LANGSMITH_TRACING: "true" };
    expect(prepareTracing(loadConfig({ LANGSMITH_TRACING: "true" }), env)).toBe(false);
    expect(env.LANGSMITH_TRACING).toBe("false");
  });

  it("stays off when the switch is not set, even with a key", () => {
    const env: Record<string, string | undefined> = {};
    expect(prepareTracing(loadConfig({ LANGSMITH_API_KEY: "lsv2_test" }), env)).toBe(false);
  });
});
