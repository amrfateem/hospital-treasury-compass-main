/**
 * Completes the deliverable folder release/<version>/:
 * copies the Arabic user guide PDF and writes SHA256SUMS.txt.
 */
import { createHash } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(".");
const version = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).version;
const dir = join(root, "release", version);
if (!existsSync(dir)) throw new Error(`release/${version} missing. Build the installer first.`);

const guide = join(root, "docs", "AlRahmaHospital-User-Guide-AR.pdf");
if (!existsSync(guide)) throw new Error("docs/AlRahmaHospital-User-Guide-AR.pdf is missing.");
copyFileSync(guide, join(dir, "AlRahmaHospital-User-Guide-AR.pdf"));

const files = readdirSync(dir)
  .filter((name) => statSync(join(dir, name)).isFile() && name !== "SHA256SUMS.txt")
  .sort();
const lines = files.map((name) => {
  const hash = createHash("sha256")
    .update(readFileSync(join(dir, name)))
    .digest("hex");
  return `${hash}  ${name}`;
});
writeFileSync(join(dir, "SHA256SUMS.txt"), lines.join("\n") + "\n", "utf8");
console.log("release folder:", dir);
for (const line of lines) console.log(line);
