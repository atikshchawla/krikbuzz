# Wicket alerts

On the live feed, choose **Turn on** under **Wicket alerts** and allow notifications.
This opts the current browser into future wickets for demo across games. No account
is required. **Turn off** deletes the matching device record and unsubscribes the
browser. A notification already in transit may still appear. The offline view
keeps writes hidden.

| Ready | Enabled | Permission blocked |
| --- | --- | --- |
| ![Turn on](images/push-off.png) | ![Turn off](images/push-on.png) | ![Blocked](images/push-blocked.png) |

These screenshots use a local fixture with simulated browser APIs.

## Configuration

Use the existing MongoDB setup and the gateway start command in
[free cloud runtime](free-cloud-runtime.md). Supply the same environment to
the gateway and Next child.

- `DATABASE_URL` points to the application database with the existing unique
  endpoint and delivery indexes. Regenerate Prisma after checkout. The optional
  `subscribedAt` field needs no new MongoDB index. Undated records remain silent
  until the device opts in again.
- `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` are a matching base64url P-256 pair.
  Keep both in server settings. Only the public key reaches the browser.
- `RENDER_EXTERNAL_URL` is the public HTTPS origin, supplied by Render. Set it
  explicitly on other hosts. Missing subject or invalid keys disable enrollment
  and sending. Supplying only one key fails the existing startup validation.

## Delivery and recovery

`GET /api/push` returns the public key or null. Send the browser subscription
as JSON to the same path with POST to check status, PUT to opt in or DELETE
to opt out. These calls require the same origin and validate endpoint and keys.
Treat subscriptions as secrets. Never log them.

Only new committed simulator and admin wickets trigger dispatch. No replay,
history query or durable retry runs. Each unique subscription, match and sequence
is claimed before sending. A process exit or transient failure can lose an alert.
The encrypted request has a five-second timeout and redirects fail. Supported
endpoints are restricted to FCM, Mozilla, Apple and Windows push service URLs.
HTTP 404 and 410 remove the expired device. The worker drops alerts older than
30 seconds and uses one notification tag per sequence. Tapping opens the match.

For a device check, use HTTPS and a compatible browser. On iPhone launch the
installed Home Screen app. Close old tabs so the updated worker activates.
Enable alerts, reload to confirm the setting and background the app. Check for
one alert on the next wicket, tap to return, then turn alerts off and verify
the next wicket stays silent. If blocked, allow notifications in site settings
and reload. After a key rotation, remove the old subscription before enrolling again.

To disable delivery, remove both VAPID variables together and restart. Existing
subscriptions can still be removed. To roll back the UI and worker, revert the
feature and let the previous worker activate. No database rollback is necessary.
