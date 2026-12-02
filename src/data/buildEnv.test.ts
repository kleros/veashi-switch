import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Vite replaces `import.meta.env.NAME` by that one value in a build, but a bare `import.meta.env` (kept in a variable,
// passed along, indexed) by the object of every VITE_ variable of the build's environment: a dev-only URL such as
// VITE_X402_TEST_SIGNER_URL would then ship in dist/. Every read must name its variable.

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return sources(path);
    return /\.(ts|tsx)$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [path] : [];
  });
}

describe("build variables", () => {
  it("are read by name only, never as the whole import.meta.env", () => {
    const bare = sources(join(__dirname, "..")).flatMap((file) =>
      readFileSync(file, "utf8")
        .split("\n")
        .flatMap((line, i) => (/import\.meta\.env(?!\.[A-Za-z_])/.test(line) && !/^\s*(\/\/|\*)/.test(line) ? [`${file}:${i + 1}`] : [])),
    );
    expect(bare).toEqual([]);
  });
});
