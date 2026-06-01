// GET /p/:uuid/index.html?t=<jwt>
//
// The one and only public endpoint of bounce-prototype-host. Steps:
//
//   1. Parse the `:uuid` segment and the `t` (JWT) query param.
//   2. Verify the JWT against SUPABASE_JWT_SECRET (same secret Bounce uses
//      to mint magic-link sessions). On any failure: render a styled
//      "session expired / not found" page with 403. The page is the
//      iframe body, so the client still sees an intentional message
//      instead of a browser-default error.
//   3. Look up the bounce_updates row whose prototype_html_id matches the
//      requested uuid and confirm its project_id matches the JWT's
//      bounce_project_id claim. This is the actual authorization step —
//      a JWT for project A can't view a prototype belonging to project B.
//   4. Service-role-fetch the file from `bounce-prototypes-html` storage,
//      stream it back with Content-Type: text/html and the CSP that the
//      Bounce iframe expects (frame-ancestors locked to Bounce, scripts
//      allowed inside the sandbox because Claude Design exports need them).
//
// Cross-origin isolation guarantees come from the combination of:
//   - This response sets `Content-Security-Policy: frame-ancestors ...`
//     so only Bounce can embed it.
//   - The Bounce iframe sets `sandbox="allow-scripts allow-forms allow-popups"`
//     WITHOUT allow-same-origin, so the prototype JS can't read Bounce's
//     storage even though they're on different origins.
//
// We deliberately do NOT set X-Frame-Options (it conflicts with
// frame-ancestors and offers strictly less control).

import type { Context } from "@netlify/functions";
import { createClient } from "@supabase/supabase-js";
import { verifyMagicLinkJwt } from "./_shared/jwt";
import { expiredSessionPage, type ExpiredReason } from "./_shared/expiredSessionPage";

const BUCKET = "bounce-prototypes-html";

// TODO: dev-preview hook would attach here — accept a dev-mode JWT
// (minted from the dev's Supabase session) and skip the magic-link claim
// check so admins can preview their own prototypes inline without
// generating a magic link.

function unauthorized(reason: ExpiredReason): Response {
  return new Response(expiredSessionPage(reason), {
    status: 403,
    headers: {
      "content-type": "text/html; charset=utf-8",
      ...cspHeaders(),
    },
  });
}

function cspHeaders(): Record<string, string> {
  const bounce = (process.env.BOUNCE_ORIGIN ?? "https://bounce-codecafe.netlify.app").replace(
    /\/$/,
    "",
  );
  // `unsafe-inline` and `unsafe-eval` are intentional: Claude Design HTML
  // exports inline their styles + sometimes runtime-evaluate small chunks.
  // Stripping them would silently break legitimate prototypes. The
  // security model relies on origin isolation + sandbox, not on
  // hardening the prototype's own JS.
  const csp = [
    "default-src 'self' 'unsafe-inline' 'unsafe-eval' data: blob: https:",
    `frame-ancestors ${bounce} https://*--bounce-codecafe.netlify.app`,
  ].join("; ");
  return {
    "content-security-policy": csp,
    // Standard hardening.
    "referrer-policy": "no-referrer",
    "x-content-type-options": "nosniff",
    "cross-origin-opener-policy": "same-origin",
    // No caching: the JWT in the URL is short-lived and we don't want
    // intermediaries holding bytes addressed to a previous session.
    "cache-control": "private, no-store",
  };
}

export default async (request: Request, _context: Context): Promise<Response> => {
  const url = new URL(request.url);

  // Path is `/p/:uuid/index.html`. We accept extra path segments to be
  // forgiving but the function only ever serves the index.html for a
  // given uuid.
  const segments = url.pathname.split("/").filter(Boolean);
  // Expecting ["p", uuid, ...] OR (under .netlify/functions/serve/*)
  // ["",".netlify","functions","serve", "p", uuid, ...] — pull the segment
  // after "p".
  const pIdx = segments.indexOf("p");
  const uuid = pIdx >= 0 ? segments[pIdx + 1] : undefined;
  if (!uuid || !/^[0-9a-f-]{36}$/i.test(uuid)) {
    return unauthorized("prototype_not_found");
  }

  const token = url.searchParams.get("t") ?? "";
  if (!token) return unauthorized("missing_token");

  const claims = verifyMagicLinkJwt(token);
  if (!claims) {
    // Verifier folds invalid-sig + expired into one null. We can't tell
    // them apart without re-parsing — surface as the more common case.
    return unauthorized("expired_token");
  }

  // Look up the prototype's project_id and confirm it matches the JWT.
  // We use service-role here because the bucket has no magic-link RLS
  // policies (clients never touch it directly).
  const supabaseUrl = process.env.SUPABASE_URL ?? "";
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  if (!supabaseUrl || !serviceKey) {
    console.error("[serve] missing SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY");
    return new Response("server misconfigured", { status: 500 });
  }
  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: row, error: lookupErr } = await admin
    .from("bounce_updates")
    .select("project_id, prototype_html_id")
    .eq("prototype_html_id", uuid)
    .maybeSingle();
  if (lookupErr) {
    console.error("[serve] update lookup failed", lookupErr);
    return new Response("lookup failed", { status: 500 });
  }
  if (!row) return unauthorized("prototype_not_found");

  if (row.project_id !== claims.bounce_project_id) {
    return unauthorized("wrong_project");
  }

  // Fetch the file. Storage path is `{project_id}/prototypes/{uuid}/index.html`.
  const storagePath = `${row.project_id}/prototypes/${uuid}/index.html`;
  const { data: blob, error: dlErr } = await admin.storage
    .from(BUCKET)
    .download(storagePath);
  if (dlErr || !blob) {
    console.error("[serve] storage download failed", storagePath, dlErr);
    return unauthorized("prototype_not_found");
  }

  // Stream the HTML back. Don't rewrite the bytes — anything we touch is
  // another way to silently break a legitimate prototype.
  const body = await blob.arrayBuffer();
  return new Response(body, {
    status: 200,
    headers: {
      "content-type": "text/html; charset=utf-8",
      ...cspHeaders(),
    },
  });
};
