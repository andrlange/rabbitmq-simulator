import { readFileSync } from "node:fs";
import { defineConfig } from "vitest/config";

const pkg: unknown = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8"));
const version = typeof pkg === "object" && pkg !== null && "version" in pkg && typeof pkg.version === "string" ? pkg.version : "0.0.0";

export default defineConfig({
  define: { RMQSIM_VERSION: JSON.stringify(version), RMQSIM_HOSTED: "false" },
  test: {
    include: ["src/**/*.test.ts", "build/**/*.test.ts"],
    environment: "node",
  },
});
