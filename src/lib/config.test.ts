import { describe, expect, it } from "vitest";
import { loadConfig, MissingSettingError, requireSetting } from "@/lib/config";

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
