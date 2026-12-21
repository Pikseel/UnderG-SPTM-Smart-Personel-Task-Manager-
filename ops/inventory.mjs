import { readFileSync } from "node:fs";
const { packages } = JSON.parse(readFileSync("package-lock.json", "utf8"));
// These packages use the legacy "licenses" key, which npm omits from lockfile metadata.
const legacy = {
  "qrcode-terminal@0.11.0": "Apache-2.0",
  "requireg@0.2.2": "MIT",
};
const rows = new Set();
for (const [path, pkg] of Object.entries(packages)) {
  if (!path.includes("node_modules/") || pkg.link) continue;
  const name = pkg.name ?? path.split("node_modules/").at(-1);
  rows.add(
    [
      name,
      pkg.version,
      pkg.license || legacy[name + "@" + pkg.version] || "CHECK",
      pkg.dev ? "dev" : "runtime / optional",
    ].join("\t"),
  );
}
console.log(
  ["Package\tVersion\tLicense\tScope", ...Array.from(rows).sort()].join("\n"),
);
