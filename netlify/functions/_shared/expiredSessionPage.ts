// HTML response body for the "your session can't view this" case.
//
// Surfaces as an iframe replacement when the JWT is missing, malformed,
// expired, or doesn't grant access to the requested prototype. Looks
// intentional (not like a server error) so the client knows what to do
// without bouncing them to a dead-end stack trace.
//
// SECURITY: this page renders inside the same sandboxed iframe as a
// successful prototype response, so we keep the response body fully
// self-contained — no external scripts, fonts, or images. The CSP applied
// at the function layer matches what a real prototype gets, so embedding
// in Bounce keeps working.

export type ExpiredReason =
  | "missing_token"
  | "invalid_token"
  | "expired_token"
  | "wrong_project"
  | "prototype_not_found";

const COPY: Record<ExpiredReason, { title: string; body: string }> = {
  missing_token: {
    title: "Session needed",
    body:
      "This prototype is only viewable from inside the Bounce client link " +
      "your team sent you. Open the original Bounce update and the preview " +
      "will load here.",
  },
  invalid_token: {
    title: "Couldn't verify session",
    body:
      "Your session token didn't pass verification. Reopen Bounce from your " +
      "client link and try again — that re-issues a fresh session.",
  },
  expired_token: {
    title: "Session expired",
    body:
      "Your magic-link session has timed out. Reopen Bounce from your client " +
      "link — Bounce will issue a fresh session and this preview will work " +
      "again.",
  },
  wrong_project: {
    title: "Different project",
    body:
      "This prototype belongs to another project than the one your session " +
      "is scoped to. Open it from the original Bounce update that links to " +
      "it.",
  },
  prototype_not_found: {
    title: "Prototype not found",
    body:
      "This prototype may have been removed or replaced. Reload the Bounce " +
      "update — if there's a newer prototype, the link will update to point " +
      "at it.",
  },
};

export function expiredSessionPage(reason: ExpiredReason): string {
  const { title, body } = COPY[reason];
  // Inlined styles only. No remote fetches: the iframe is sandboxed without
  // `allow-same-origin`, so anything network-y from inside the page would
  // be a noisy non-functional request.
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1" />
    <title>${escapeHtml(title)} · Bounce prototype host</title>
    <style>
      :root { color-scheme: light; }
      * { box-sizing: border-box; }
      html, body { margin: 0; padding: 0; height: 100%; }
      body {
        background: #f7f4ee;
        color: #1a130d;
        font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI",
          Roboto, sans-serif;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 28px 22px;
      }
      .card {
        max-width: 360px;
        width: 100%;
        text-align: left;
      }
      .badge {
        display: inline-block;
        font-size: 10.5px;
        letter-spacing: 0.1em;
        text-transform: uppercase;
        color: #b85c4a;
        background: rgba(184,92,74,0.10);
        padding: 4px 9px;
        border-radius: 999px;
        margin-bottom: 14px;
      }
      h1 {
        font-size: 21px;
        letter-spacing: -0.02em;
        margin: 0 0 12px;
        line-height: 1.2;
      }
      p {
        font-size: 14px;
        line-height: 1.6;
        color: #6b5e54;
        margin: 0;
      }
      .reason {
        margin-top: 22px;
        font-family: ui-monospace, "JetBrains Mono", monospace;
        font-size: 11px;
        color: #a89c8e;
        letter-spacing: 0.02em;
      }
    </style>
  </head>
  <body>
    <main class="card">
      <span class="badge">Bounce · prototype host</span>
      <h1>${escapeHtml(title)}</h1>
      <p>${escapeHtml(body)}</p>
      <div class="reason">code: ${escapeHtml(reason)}</div>
    </main>
  </body>
</html>`;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}
