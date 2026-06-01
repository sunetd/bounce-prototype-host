# bounce-prototype-host

Cross-origin host for HTML prototypes uploaded through
[Bounce](https://github.com/codecafe/bounce). Lives on its own Netlify
site so embedded prototype HTML can't read Bounce's cookies, localStorage,
or Supabase session even if it's hostile.

## Architecture

```
Bounce (bounce-codecafe.netlify.app)
  ├── admin uploads file via /.netlify/functions/upload-prototype
  │     → writes to Supabase Storage bucket `bounce-prototypes-html`
  │       at  `{project_id}/prototypes/{uuid}/index.html`
  │
  └── client view embeds <iframe sandbox="allow-scripts allow-forms allow-popups"
        src="https://bounce-prototypes.netlify.app/p/{uuid}/index.html?t={magic_link_jwt}">

bounce-prototypes.netlify.app  (this repo)
  ├── GET /p/:uuid/index.html?t=<jwt>
  │     1. Verify the JWT (HS256, shared SUPABASE_JWT_SECRET)
  │     2. Look up the matching bounce_updates row, confirm its
  │        project_id matches the JWT's bounce_project_id claim
  │     3. Service-role-fetch the file from storage, stream it back
  │        with CSP frame-ancestors locked to Bounce's origins
  │
  └── GET /  →  branded landing page (no prototype content)
```

## Why a separate Netlify site?

Hosting the uploaded HTML at a different *origin* than Bounce is what
makes it safe to run untrusted client code inside. If both sides shared
an origin, the embedded JS could read Bounce's `localStorage` /
`sessionStorage` / cookies and exfiltrate the magic-link JWT.

The iframe sandbox (without `allow-same-origin`) is the second layer:
even within its own origin, the prototype can't write anywhere
persistent.

## Security model

| Layer                 | Defends against                          |
| --------------------- | ---------------------------------------- |
| Separate origin       | Cross-origin storage / cookie reads      |
| iframe sandbox        | Same-origin storage writes               |
| CSP `frame-ancestors` | Other sites embedding the prototype URL  |
| Mandatory `?t=` JWT   | Anonymous access to private prototypes   |
| Project-scoped claim  | Cross-project access (project A → B)    |
| No `?t` echo in HTML  | JWT leakage via DOM/console              |
| `Cache-Control: no-store` | Intermediaries holding stale tokens  |

CSP keeps `'unsafe-inline'` and `'unsafe-eval'` because Claude Design's
HTML exports inline their styles and sometimes runtime-evaluate small
chunks. Hardening that layer would silently break legitimate prototypes.
The security model relies on origin isolation + sandbox, not on hardening
the prototype's own JS.

## Environment

Set these in the Netlify dashboard:

| Variable                    | Notes                                    |
| --------------------------- | ---------------------------------------- |
| `SUPABASE_URL`              | Same Supabase project as Bounce          |
| `SUPABASE_SERVICE_ROLE_KEY` | Required to bypass RLS on lookup + read  |
| `SUPABASE_JWT_SECRET`       | Shared with Bounce for JWT HS256 verify  |
| `BOUNCE_ORIGIN`             | e.g. `https://bounce-codecafe.netlify.app` |

## Deploy

1. Create a new site in Netlify Git, pointed at this repo.
2. Set the environment variables above.
3. Push to `main` — Netlify auto-deploys.
4. Set `VITE_PROTOTYPE_HOST_URL` and `PROTOTYPE_HOST_URL` in the **Bounce**
   site's environment to the host's URL.

No build step — the `public/` directory is served as-is and the Netlify
runtime compiles the TypeScript functions on deploy.

## Local development

```
npm install
npx netlify dev
```

Set the same env vars in a local `.env` (gitignored).
