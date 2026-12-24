// Access-token signing for the custom auth system.
//
// Convex verifies these tokens through the customJwt provider in
// convex/auth.config.ts, using the public key served at /.well-known/jwks.json
// (see convex/http.ts). Only JWT_PRIVATE_KEY needs to be configured; the public
// JWKS is derived from it. Generate one with: node scripts/generate-auth-keys.mjs

import { SignJWT, importPKCS8, exportJWK, type JWK } from "jose";

export const JWT_AUDIENCE = "stockledger";
export const ACCESS_TOKEN_TTL_SECONDS = 15 * 60;
const ALG = "RS256";

function privateKeyPem(): string {
  const raw = process.env.JWT_PRIVATE_KEY;
  if (!raw) throw new Error("JWT_PRIVATE_KEY is not set. Run scripts/generate-auth-keys.mjs and set it in the Convex environment.");
  return raw.replace(/\\n/g, "\n");
}

function issuer(): string {
  const site = process.env.CONVEX_SITE_URL;
  if (!site) throw new Error("CONVEX_SITE_URL is not set (it is provided automatically on Convex deployments).");
  return site.replace(/\/$/, "");
}

function keyId(): string {
  return process.env.JWT_KEY_ID || "stockledger-1";
}

export async function signAccessToken(userId: string): Promise<string> {
  const key = await importPKCS8(privateKeyPem(), ALG);
  return await new SignJWT({ signedAt: Date.now() }) // Convex drops `iat`, and requireUser needs the time
    .setProtectedHeader({ alg: ALG, typ: "JWT", kid: keyId() })
    .setSubject(userId)
    .setIssuer(issuer())
    .setAudience(JWT_AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(`${ACCESS_TOKEN_TTL_SECONDS}s`)
    .sign(key);
}

/** Public JWKS derived from the private key (only the public RSA parameters are exposed). */
export async function publicJwks(): Promise<{ keys: JWK[] }> {
  const key = await importPKCS8(privateKeyPem(), ALG, { extractable: true });
  const full = await exportJWK(key);
  return {
    keys: [{ kty: full.kty, n: full.n, e: full.e, alg: ALG, use: "sig", kid: keyId() }],
  };
}
