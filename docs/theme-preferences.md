# Color theme

Use **Color theme** in the match header or below the sign-in form. On small screens the monitor, sun and moon represent System, Light and Dark. Tab to the native selector and use the arrow keys, or open it to see the names.

System follows device changes immediately. Light and Dark store only the chosen word under `krikbuzz-theme` in this browser. System removes the key. Missing or invalid settings fall back to System. When storage is blocked, changes still apply to the open page and may be lost on reload.

The root layout reads the preference before paint. CSS uses `color-scheme` and `light-dark()` to resolve the palette, including native form controls. Keep the stadium, crests and mint score strip on their fixed colors. Solid badges and buttons use separate background tokens so their white labels remain legible.

The standalone offline scorecard reads the same key without loading app assets. When changing its HTML, update the shell cache version in the service worker. The saved match has a separate storage key.

## Local verification

Run `bun test tests/unit/theme.test.ts tests/unit/offline.test.ts`. In a browser switch between both device appearances in System, then select the opposite explicit theme and reload. Check the match, sign-in and cached scorecard at 320px and desktop width.

The screenshots below use a local match fixture without a live hub or provider services. Reconnecting and unavailable commentary are expected.

[Light desktop](images/theme-desktop-light.png) · [Dark desktop](images/theme-desktop-dark.png) · [Mobile feed](images/theme-mobile-dark.png) · [Sign-in](images/theme-login.png) · [Offline card](images/theme-offline.png)
