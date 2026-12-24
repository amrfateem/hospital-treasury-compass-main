/**
 * Signs the NSIS installer in release/<version>/ with the internal code-signing leaf certificate.
 * Run after `npm run app:installer`.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(".");
const version = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).version;
const releaseDir = process.argv[2] ? resolve(process.argv[2]) : join(root, "release", version);
if (!existsSync(releaseDir)) {
  throw new Error(`release/${version} not found. Run \`npm run app:installer\` first.`);
}
const thumbprint = readFileSync(join(root, "signing", "leaf-thumbprint.txt"), "utf8").trim();
const files = readdirSync(releaseDir).filter((name) =>
  /^AlRahmaHospital_.*-setup\.exe$/.test(name),
);
if (!files.length) {
  throw new Error(
    `No NSIS installer found in release/${version}/. Run \`npm run app:installer\` first.`,
  );
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

for (const name of files) {
  const file = join(releaseDir, name);
  const command =
    `$c = Get-ChildItem Cert:\\CurrentUser\\My | Where-Object { $_.Thumbprint -eq '${thumbprint}' }; ` +
    `if (-not $c) { throw 'signing certificate not found' }; ` +
    `$s = Set-AuthenticodeSignature -FilePath '${file.replace(/'/g, "''")}' -Certificate $c -TimestampServer 'http://timestamp.digicert.com' -HashAlgorithm SHA256; ` +
    `Write-Output $s.Status; if ($s.Status -eq 'NotSigned') { exit 1 }`;
  let status = "";
  // Antivirus/Explorer may briefly hold a freshly written setup exe; retry before giving up.
  for (let attempt = 0; attempt < 10 && !status; attempt++) {
    try {
      status = execFileSync("powershell.exe", ["-NoProfile", "-Command", command], {
        encoding: "utf8",
      }).trim();
    } catch {
      await sleep(1000);
    }
  }
  if (!status || status === "NotSigned")
    throw new Error(`Could not sign ${name} (${status || "no status"}).`);
  console.log(`${name} -> ${status}`);
}
