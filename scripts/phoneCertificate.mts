import { execFileSync } from "node:child_process";
import { X509Certificate } from "node:crypto";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { networkInterfaces } from "node:os";
import { join } from "node:path";

/**
 * A self-made certificate for this computer's Wi-Fi addresses, so a phone can open the dev server over https.
 * iOS 27 runs the engine about 16 times slower on plain http pages (https://bugs.webkit.org/show_bug.cgi?id=324968).
 * It is made again when the Wi-Fi address changes, and stays in the git-ignored private folder.
 */
export function phoneCertificate(root: string): { key: Buffer; cert: Buffer } {
  const folder = join(root, "private", "phone-certificate");
  const key = join(folder, "key.pem");
  const cert = join(folder, "cert.pem");
  const addresses = Object.values(networkInterfaces())
    .flatMap((list) => list ?? [])
    .filter((entry) => entry.family === "IPv4")
    .map((entry) => entry.address);

  if (!stillGood(key, cert, addresses)) {
    mkdirSync(folder, { recursive: true, mode: 0o700 });
    const names = ["DNS:localhost", ...addresses.map((address) => `IP:${address}`)].join(",");
    // CA:FALSE means it can only ever vouch for this one server, not for other sites.
    const settings = `[req]
distinguished_name = name
x509_extensions = extensions
prompt = no
[name]
CN = Threefold on this computer
[extensions]
basicConstraints = critical, CA:FALSE
keyUsage = critical, digitalSignature
extendedKeyUsage = serverAuth
subjectAltName = ${names}
`;
    execFileSync(
      "openssl",
      ["req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes", "-days", "365", "-config", "/dev/stdin", "-keyout", key, "-out", cert],
      { input: settings, stdio: ["pipe", "ignore", "pipe"] },
    );
  }
  return { key: readFileSync(key), cert: readFileSync(cert) };
}

function stillGood(key: string, cert: string, addresses: string[]): boolean {
  if (!existsSync(key) || !existsSync(cert)) return false;
  const current = new X509Certificate(readFileSync(cert));
  const tomorrow = Date.now() + 24 * 60 * 60 * 1000;
  return new Date(current.validTo).getTime() > tomorrow && addresses.every((address) => current.checkIP(address));
}
