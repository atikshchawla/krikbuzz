# Email sign-in

Set `DATABASE_URL` for a named MongoDB replica-set database and `SESSION_SECRET`
to at least 32 random characters in the server environment. Follow
[storage setup](storage.md) for client generation and indexes. Keep the same
secret across instances. Changing it invalidates existing sessions. The public
shell and health check work without either setting.

Open `/login` over HTTPS or on localhost. To resume a panel, use
`/login?panel=predictions`, `/login?panel=chat` or `/login?panel=ask`.
Successful sign-in navigates to `/?panel=…` for those values and `/` otherwise.
The match page owns panel selection. A fan must confirm any prediction again.
The form relies on JavaScript and never stores a token in web storage.

## API

Use JSON requests for signup and login. Email is trimmed and lowercased.
Names are trimmed and limited to 80 characters. Passwords are 8–128 characters
and are hashed with Argon2id. The server ignores client-supplied roles.

| Route | Input | Success |
| --- | --- | --- |
| `POST /api/auth/signup` | `{email,password,name}` | 200 with `{token,user}` for a new fan |
| `POST /api/auth/login` | `{email,password}` | 200 with `{token,user}` |
| `GET /api/auth/session` | Current session | 200 with `{user}` |
| `POST /api/auth/logout` | Current session | 204, revokes this session and clears the cookie |

A public user contains only `id`, `email`, `name` and `role`. Duplicate signup
returns 409. Malformed fields return 400 and non-JSON credentials return 415.
Invalid credentials or sessions return 401. Unavailable storage or session
configuration can return 503. Auth responses use `Cache-Control: no-store`.
Keep tokens and response bodies out of logs.

API clients send `Authorization: Bearer <token>`. An explicit authorization
header takes precedence over the browser cookie. The browser uses a host-only,
Secure, HttpOnly, SameSite=Lax cookie. Preserve the original Host at the
gateway. Browser signup, login and cookie-authenticated writes require matching
Origin, with HTTP allowed on loopback for local development. The database stores
a keyed digest of each random token. Sessions expire after seven days.

## Protecting routes

Use `requireUser(request)` for signed-in callers or `requireAdmin(request)` for
the simulator. Check the returned value before doing work. Both helpers resolve
the current database role on each request. A signed-in fan gets 403 on the
admin path.

```ts
import { requireAdmin } from "@/lib/server/auth";

const user = await requireAdmin(request);
if (user instanceof Response) return user;
```

## Provisioning an admin

Use a trusted terminal with the intended database configured. Pipe one JSON
object with `email`, `name` and `password` from a private secret source to
`bun scripts/provision-admin.ts` on standard input. For example, in PowerShell
with a protected JSON file outside the checkout, run

```powershell
Get-Content -Raw -LiteralPath $env:ADMIN_INPUT_FILE | bun scripts/provision-admin.ts
```

Keep the input out of shell arguments, logs and source control. The command
only creates new accounts. It exits with code 1 on invalid input, duplicate
email or storage failure. It never upgrades an existing account. Sign in using
the normal email endpoint afterwards.

## Verification

Run `bun run test:integration` for a disposable local replica, including
admin creation and denial checks. Run `bun run build` then
`bun run test:contract` for production HTTP checks. For a browser smoke test,
create a fan at `/login?panel=chat`, verify the returned URL, confirm the
session with `GET /api/auth/session`, then send a same-origin POST to logout
and verify the session endpoint returns 401. Repeat on the deployed origin
before release.
