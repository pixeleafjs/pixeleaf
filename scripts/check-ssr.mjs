import { execFileSync } from "node:child_process";
import { readdir, readFile } from "node:fs/promises";

const packages = new URL("../packages/", import.meta.url);
const consumer = new URL("../tests/types/", import.meta.url);

for (const entry of await readdir(packages, { withFileTypes: true })) {
  if (!entry.isDirectory()) continue;
  const manifest = new URL(entry.name + "/package.json", packages);
  const { name } = JSON.parse(await readFile(manifest, "utf8"));
  // Separate processes prevent a previous import from supplying browser globals.
  execFileSync(
    process.execPath,
    ["--input-type=module", "--eval", "await import(process.argv[1])", name],
    {
      cwd: consumer,
      stdio: "inherit",
    },
  );
  console.log("SSR import OK", name);
}
