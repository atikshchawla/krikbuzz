# Google sign-in

Google is optional. Leave all three Google settings blank for email-only login.
The server rejects partial Google configuration. The button on `/login` and
the Google routes also require the [email auth prerequisites](email-auth.md),
including `DATABASE_URL` and `SESSION_SECRET`.

## Configure a web client

Create an OAuth web application in Google Cloud and configure its consent
screen and test users. Register the exact authorized redirect URI for each
environment you use. Set `GOOGLE_REDIRECT_URI` to the matching value with
no trailing slash, query or fragment.

| Environment | Recommended authorized redirect URI |
| --- | --- |
| Render | `https://krikbuzz-48vx.onrender.com/api/auth/callback/google` |
| Local development | `http://localhost:3000/api/auth/callback/google` |

Existing clients can keep `/api/auth/google/callback` if the registered URI
matches `GOOGLE_REDIRECT_URI` exactly. Both paths require HTTPS except on
`localhost`, where HTTP is also allowed.

Set `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and `GOOGLE_REDIRECT_URI`
in the host's server environment or ignored local configuration, then restart.
Use the same host when starting sign-in so the browser returns its host-only
cookie. The server uses the configured redirect URI for both OAuth requests.
Keep callback query strings, cookies and provider responses out of logs.

## What happens at sign-in

1. `GET /api/auth/google/start` redirects to Google with OpenID, email and
   profile scopes. A Secure, HttpOnly, SameSite=Lax cookie holds the encrypted
   state, nonce, S256 PKCE verifier and allowed panel for ten minutes.
   Starting another attempt in the same browser replaces that cookie.
2. `GET /api/auth/callback/google` checks the browser state before exchanging
   the code. It verifies the signed ID token using Google's public keys and
   checks issuer, client audience, authorized party if present, timestamps,
   nonce, subject and verified email. See [Google OpenID Connect](https://developers.google.com/identity/openid-connect/openid-connect)
   and [OAuth security guidance](https://www.rfc-editor.org/rfc/rfc9700.html#section-2.1.1).
3. A returning user is identified by Google subject. The original account
   and role stay intact when an email changes. A new subject creates a fan,
   identity and session in one nested write. If another account owns the
   normalized email, use the original sign-in method. Linking is unavailable.
4. Success sets the existing seven-day revocable session cookie and redirects
   to `/` or `/?panel=predictions`, `/?panel=chat` or `/?panel=ask`. No action
   is submitted. Cancellation or failure returns to `/login`. The callback
   clears the temporary cookie and discards provider tokens.

## Verification and rollback

Run `bun test ./tests/unit/google.test.ts ./tests/unit/config.test.ts`,
`bun run test:integration`, then `bun run build` and
`bun test ./tests/contract/google.test.ts ./tests/contract/email-auth.test.ts`.
These tests use temporary signing keys, mocked token and public key responses,
and a disposable local MongoDB replica. They require no provider account.

When credentials are supplied, open `/login?panel=chat` on the configured
origin. Cancel once, retry, select a new test account and check the return URL
and `GET /api/auth/session`. Sign out and repeat with the same account to check
that the user ID is stable. Try an email already registered with a password
and confirm that sign-in is refused.

To disable Google, clear all three Google settings together and restart.
Existing sessions remain valid until expiry or revocation. Google-only fans
will need the integration restored to sign in again. No schema change or
account deletion is required.
