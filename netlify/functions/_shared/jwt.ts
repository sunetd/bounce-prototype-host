// HS256 magic-link JWT verifier — pared-down copy of the same function in
// the main Bounce repo. Kept verbatim signature-wise so a token minted by
// Bounce verifies here without modification.
//
// We only need verify() here. The host never mints tokens.

import { createHmac, timingSafeEqual } from "node:crypto";

export interface MagicLinkClaims {
  sub: string;
  exp: number;
  iat: number;
  iss: "bounce";
  role: "anon";
  bounce_project_id: string;
  bounce_magic_link_id: string;
}

function base64urlDecode(input: string): Buffer {
  const pad = input.length % 4 === 0 ? "" : "=".repeat(4 - (input.length % 4));
  return Buffer.from(
    input.replace(/-/g, "+").replace(/_/g, "/") + pad,
    "base64",
  );
}

function base64url(input: Buffer): string {
  return input
    .toString("base64")
    .replace(/=+$/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
}

export function verifyMagicLinkJwt(token: string): MagicLinkClaims | null {
  const secret = process.env.SUPABASE_JWT_SECRET ?? "";
  if (!secret) {
    console.error("[jwt] SUPABASE_JWT_SECRET not set");
    return null;
  }
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [encodedHeader, encodedPayload, signature] = parts;

  const expected = base64url(
    createHmac("sha256", secret)
      .update(`${encodedHeader}.${encodedPayload}`)
      .digest(),
  );

  const sigBuf = Buffer.from(signature);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const claims = JSON.parse(
      base64urlDecode(encodedPayload).toString("utf8"),
    ) as MagicLinkClaims;
    if (claims.exp < Math.floor(Date.now() / 1000)) return null;
    if (claims.iss !== "bounce") return null;
    if (!claims.bounce_project_id) return null;
    return claims;
  } catch {
    return null;
  }
}
