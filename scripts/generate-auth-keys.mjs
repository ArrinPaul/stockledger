// Generates the RSA key used to sign Stockwell access tokens.
// Usage:  node scripts/generate-auth-keys.mjs
// Then:   npx convex env set JWT_PRIVATE_KEY "<printed value>"
// Keep the key secret. Never commit it.
import { generateKeyPairSync } from "node:crypto";

const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const pem = privateKey.export({ type: "pkcs8", format: "pem" }).toString().trim();
console.log("JWT_PRIVATE_KEY (single line, safe to paste into `npx convex env set`):\n");
console.log(pem.replace(/\n/g, "\\n"));
