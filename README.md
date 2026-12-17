# SnapWall

A working live-event photo wall branded for Nera: selected guests open a shared camera link, capture or choose a photo, confirm it, and see it arrive as a large centered photo layered over previous moments.

The event slogan is **Fire Up Your Talent!**, displayed in the wall header and camera heading. It uses the saved event name and can be edited from the admin dashboard.

Built with HTML, CSS, JavaScript, GSAP, Canvas, Supabase Auth / Database / Realtime / private Storage, and a Vercel Node API. No guest accounts are required.

## Live application

- Wall: https://nera-snapwall.vercel.app/
- Guest camera: https://nera-snapwall.vercel.app/camera.html
- Admin: https://nera-snapwall.vercel.app/admin.html

Open the wall on the event display and privately share the guest camera URL with the people you want to contribute. The wall has no QR code or public camera invitation. The camera link is not an access credential: anyone who receives or discovers it can submit, and recipients can forward it. Use moderation and pause controls as needed.

On a phone, open the shared HTTPS camera URL, allow camera access, capture a photo, then confirm it. HTTPS, production API routing, private uploads, moderation and Realtime have been verified. Physical iOS/Android camera switching and permissions should be checked on the event's actual devices.

The supplied Nera wordmark is bundled at `public/nera-logo.png`. The wall and guest camera use the supplied Top Chef cooking artwork, with a transparent Top Chef logo beside Nera at the upper left of the wall and centered in the camera header. It uses the same width as the Nera wordmark. Photo frames have no captions or hearts. Yellow `#f8ef2c` and navy `#131422` remain the accent/control colors. A compact header/footer leaves nearly the entire display for the photos. Shared branding lives in `src/nera.css`; event artwork and mobile overrides live in `src/top-chef.css`. Admin logo/background customization remains available.

The wall starts in **latest photo mode**: a large 16:9 landscape frame near the top of the photo area shows the latest photo, with up to three older frames underneath. Both wall views fill their frames edge to edge, cropping from the center when an image has different proportions. Each newly approved photo smoothly lands on top and stays there. Press **Play** in the bottom wall toolbar to start the horizontal 16:9 carousel, at any photo count. Press **Pause** to return immediately to the latest snapped photo with a smooth entrance. These display controls do not pause submissions; that separate control remains in the admin dashboard. Display mode applies to the current screen and returns to latest photo mode after a full reload.

Responsive WebP backgrounds are 34 KiB (desktop) and 12 KiB (mobile); the transparent 300 px logo is 21 KiB. Media-specific preloads request the appropriate background, and the camera uses a fixed artwork layer instead of `background-attachment: fixed`. Asset preparation and reproduction instructions are in [`docs/EVENT_ASSETS.md`](docs/EVENT_ASSETS.md).

The Supabase server key and rate-limit salt are stored in Vercel as non-revealable Secret variables scoped to Production. Preview deployments do not receive those credentials.

## Run locally

Use Node.js 20.18+ (Node 22 LTS recommended).

```powershell
npm ci
if (-not (Test-Path .env.local)) { Copy-Item .env.example .env.local }
npm run dev
```

- Wall: http://localhost:5173/
- Guest camera: http://localhost:5173/camera.html
- Event studio: http://localhost:5173/admin.html
- Configured Supabase admin credentials are stored in ignored `.local/ADMIN_ACCESS.txt`.
- In demo mode only, the local admin password is `snapwall-demo` (change `DEMO_ADMIN_PASSWORD` in `.env.local`). No email is needed in demo mode.

Keep the existing `.env.local` in this installation; it already connects the application to Supabase. The copy command above only creates it on a fresh checkout.

Without Supabase configuration, the development server starts in clearly labeled **local preview mode**. It is functional: real image uploads, server validation, moderation, settings, downloads, and reset. Images and event data persist in ignored `.local/`; live notifications use server-sent events. Sessions and local quotas reset when the server restarts. Bundled inspiration photos appear only while the preview wall has no guest submissions; they are excluded from the library and downloads.

Preview mode **cannot run on Vercel**. `vite preview` serves built frontend files only; use `npm run dev` for the full local application or a Vercel preview deployment for the production build plus API.

## Connect Supabase later

The local installation is now connected to project `nwrrakbubrkoxyaihycb` (`nera-snapp-wall`). Its database, private bucket, Realtime publication and admin membership have been provisioned. The steps below also describe how to configure a different fresh project.

The active project URL, publishable key, server-only key and generated rate-limit salt are saved in ignored `.env.local`. Demo mode is disabled. Administrator credentials are in ignored `.local/ADMIN_ACCESS.txt`. Do not print or commit either file. Start with `npm run dev` and sign in at `http://localhost:5173/admin.html`.

To provision another administrator without resetting an existing account's password, run `node scripts/setup-admin.mjs admin@example.com`. It creates a missing account with a generated password in the local access file, and assigns explicit admin membership. It sends no email.

1. Create a dedicated Supabase project. In its SQL editor, execute [`supabase/schema.sql`](supabase/schema.sql) once. The script creates the event, photo metadata, admin membership, private rate-limit state, service-only RPCs, and private `snapwall` Storage bucket. It adds `photos` and `events` to `supabase_realtime` when that publication exists. Check Database → Replication if Realtime needs to be enabled separately.
2. In Authentication → Users, create your administrator with an email and a strong password. Disable public email signups. In the SQL editor, explicitly grant membership:

   ```sql
   insert into public.admin_members(user_id)
   select id from auth.users where email = 'your-admin@example.com';
   ```

3. Set these **server-side** environment variables in `.env.local` and later Vercel:

   ```dotenv
   DEMO_MODE=false
   SUPABASE_URL=https://YOUR_PROJECT.supabase.co
   SUPABASE_PUBLISHABLE_KEY=sb_publishable_YOUR_KEY
   SUPABASE_SERVICE_ROLE_KEY=YOUR_SERVER_ONLY_SERVICE_ROLE_KEY
   RATE_LIMIT_SALT=YOUR_RANDOM_64_CHARACTER_SECRET
   PUBLIC_APP_URL=https://your-snapwall-domain.example
   ```

   Generate the salt using `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`. Keep the same salt across production instances so IP/device quotas remain consistent.

4. Restart the local server. Sign in at `admin.html` with your Supabase admin email/password. A valid user without an `admin_members` row has no dashboard access.
5. Confirm two browsers receive updates, approve a moderated submission, delete it, and test a ZIP download. Hosted Supabase integration requires these credentials; the included local tests do not substitute for a deployment smoke test.

The frontend receives only the project URL and publishable key from `/api/config`. **Never use a `VITE_` variable for service credentials. Never put the service-role key into HTML, browser JavaScript, Git, or a public environment file.**

## Mobile cameras and HTTPS

Browsers permit camera access on `localhost` or a trusted HTTPS origin. A phone visiting an ordinary HTTP LAN IP is not a secure context. Opening the wall on a laptop's `localhost` does not make it reachable from a phone.

For actual event or cross-device tests, deploy a Vercel preview over HTTPS and set `PUBLIC_APP_URL` to that exact reachable origin. Open its `/camera.html` link on the phone. Alternatively, use a trusted HTTPS tunnel to the local server and set `PUBLIC_APP_URL` to the tunnel URL. Restart after changing the URL. Use a tunnel only for the duration of testing, and change the local admin password before exposing preview mode.

For LAN-only development with [mkcert](https://github.com/FiloSottile/mkcert), install its local CA on each test device, then create a certificate for the host's actual LAN IP:

```powershell
New-Item -ItemType Directory -Force .cert
mkcert -install
mkcert -cert-file .cert/local.pem -key-file .cert/local-key.pem localhost 127.0.0.1 YOUR_LAN_IP
```

Set `HTTPS_CERT=.cert/local.pem`, `HTTPS_KEY=.cert/local-key.pem`, and `PUBLIC_APP_URL=https://YOUR_LAN_IP:5173` in `.env.local`. Restart `npm run dev`. The phone must trust the issuing CA; bypassing a certificate warning is not a reliable camera test. Keep certificate keys private. Allow the port through the host firewall if necessary.

The guest page provides a photo-picker fallback when camera access is unavailable or denied. The camera preview and confirmation use 16:9 frames with center cropping to fill the frame. The browser requests up to 3840 × 2160 when the camera supports it, and the live-preview badge shows the actual input resolution. Capture files retain their proportions; smaller inputs are never enlarged. Front-camera captures preserve the mirrored preview. Rear-camera captures preserve their natural orientation. Canvas encoding starts at 96% JPEG quality with high-quality resampling; server validation encodes at 95% with full 4:4:4 color and strips metadata. Both stages adapt encoding quality and then resolution only when needed to fit the existing 4 MiB upload/storage limit. Display cropping does not modify stored photos or downloads.

For an existing database, run [`supabase/photo-quality.sql`](supabase/photo-quality.sql) in its SQL editor to expand the dimension constraints and add `events.photo_max_edge = 3840`. Refresh camera pages after applying it; `/api/config` should then report `photoMaxEdge: 3840`. No Vercel environment change is needed. Until that upgrade is applied, the application safely keeps the existing 1600-pixel cap while using the improved JPEG encoding. Fresh installations using `schema.sql` support 3840 pixels. Previously stored images retain their original quality; use new captures to evaluate the upgrade.

For the Sony α7S III connected directly to a laptop, use native USB Streaming with Output Res/Frame Rate set to 4K or 1080p, plus a compatible USB 3 cable and port. Sony documents a 720p fallback on USB 2 connections; see its [USB Streaming guide](https://helpguide.sony.net/ilc/2410/v1/en/contents/211h_usb_streaming.html). SnapWall captures the received video feed, rather than transferring a still file from the camera's memory card.

## Vercel deployment

1. Push this folder to your Git provider and import it in Vercel, or run the Vercel CLI in this directory.
2. Use the included `vercel.json`: build command `npm run build`, output `dist`, Node serverless API `api/snapwall.js`, with explicit rewrites for every `/api/*` path, including nested admin routes. Use a supported Node 22 runtime.
3. Add the production variables above to the correct Vercel environment. Set `DEMO_MODE=false`. Add no `DEMO_ADMIN_PASSWORD` in production.
4. Deploy and set `PUBLIC_APP_URL` to the final HTTPS URL (no path). Redeploy when changing environment values.
5. Open `index.html` on the LED computer, enter fullscreen, and test a phone upload using the separately shared `/camera.html` link before opening the event.

Uploads use raw binary bodies under 4 MiB, below Vercel's request-body ceiling. ZIP creation runs in the admin browser, so the server never returns a giant ZIP response. Large events can consume substantial browser memory during export; download on a desktop.

## Admin controls

- Approve pending photos or permanently delete them from the wall and Storage.
- Toggle moderation for **new** submissions. Existing pending photos still need approval.
- Pause/resume guest submissions. Already approved moments continue through the showcase queue.
- Set the event name, subtitle, hashtag, accent, animation, and spotlight duration.
- Upload or remove an event logo/background. Branding images are re-encoded as JPEG; use a solid background for logos (transparency is flattened).
- Download all non-deleted photos, including pending photos, as a ZIP.
- Reset the wall after pausing, then typing `RESET`. Branding stays; guest photos are deleted. Resume explicitly when ready.

## Security and operational boundaries

- Every application table uses RLS. Public clients can read event branding and **approved photo metadata only**. Only the owner can read their admin membership. Browser mutations and privileged RPC execution are denied even for logged-in admins; writes go through verified server endpoints.
- The bucket is private, with no guest Storage policies. Approved images receive 30-minute signed URLs through the API; pending image URLs are issued only to admins. Uploaded assets use `cacheControl: '0'` to avoid long browser caching. Previously fetched signed URLs may still be served briefly by the CDN after deletion, and CDN cache TTL is independent of token expiry. Deletion removes the source object and wall metadata immediately; edge invalidation can take up to a minute. See [Supabase CDN behavior](https://supabase.com/docs/guides/storage/cdn/smart-cdn). Strict instant revocation of already issued media URLs is outside this MVP.
- Server authentication uses Supabase `getUser(token)` plus a fresh membership lookup on every admin request. User-editable metadata is never used for authorization. Removing the membership row immediately removes admin endpoint access.
- Uploads allow JPEG, PNG, and WebP only. The server limits bytes, decoded pixels, dimensions, and animation frames, then strips metadata by re-encoding to JPEG. SVG and other active formats are refused.
- Quotas are enforced atomically in Postgres across serverless instances: 3 attempts/device/minute and 120 attempts/IP/minute. Invalid uploads consume quota. Devices use a random local identifier; IPs are HMAC-hashed with a server secret. The generous IP ceiling supports shared event Wi-Fi. Rotating identifiers/IPs can still evade anonymous quotas; add a challenge/event access code for an open internet event.
- Upload finalization locks the event row and checks current pause, moderation, and reset generation, preventing an old in-flight upload from reappearing after reset.
- Reset is a two-phase operation: transactionally tombstone metadata, delete Storage in batches, then finish. If cleanup fails, the event stays paused/resetting; retry reset to finish. Deleted-photo tombstones also keep failed cleanup invisible until retry/reset.
- Realtime notifies the browser to fetch authorized fresh state. A 10-second reconciliation catches missed notifications/deletes and refreshes signed URLs. The wall keeps the latest 500 approved photos in memory. Latest photo mode queues simultaneous arrivals in capture order, animates each over the previous photo, and keeps only four display frames. Play switches to a single horizontal row of 16:9 photo tiles continuously moving from left to right through the collection. New photos join the playing carousel directly; Pause discards the pending entrance queue and shows the latest photo. The carousel recycles a small viewport-sized tile pool, buffers incoming images off-screen, and preserves loaded sources during polling. Reduced-motion preferences use short fades in the stack and half-speed carousel movement. No manual scrolling is needed. The admin library/export paginates through all non-deleted photos.
- Branding files replaced or detached from settings are retained in Storage to avoid breaking in-flight displays. Periodically remove unused files under the event's `branding/` prefix from the Supabase dashboard. Reset intentionally retains branding.
- This is a single-event MVP. The fixed event UUID is shared in `server/defaults.mjs` and the SQL seed. Multi-event tenant isolation, audit logs, retention scheduling, advanced content moderation, and load tests are follow-up work.

## Verification

```powershell
npm test
npm run build
npm audit
```

The 43-test suite exercises actual HTTP uploads, validation, concurrent quota enforcement, private pending images, approve/delete, branding, live events, reset, logout, persistence, Vercel route rewrites and buffered binary bodies, production client initialization/configuration, stable images during signed-URL renewal, carousel geometry/wraparound, and actual controller behavior without newer browser APIs, foreground resume and reduced-motion autoplay. Latest photo state tests cover ordered burst arrivals, bounded history, URL renewal, play/pause transitions, deletion and reset. Image-quality tests cover 4K HTTP uploads, legacy database compatibility, native orientation, metadata stripping, full color, no upscaling, and oversized output prevention. A separate in-memory PostgreSQL instance (PGlite) executes the actual SQL schema and tests RLS, grants, service-only quota/finalization/reset functions, admin isolation, reset generation checks, and the existing-database quality upgrade. Supabase-owned Auth/Storage schemas are stubbed for these SQL tests; hosted Auth, Storage and WebSocket transport still require a configured project for end-to-end validation.

The configured project also passed `node scripts/smoke-supabase.mjs` against a running `npm run dev` server. It verifies real admin authentication, server authorization, a synthetic moderated upload, private Storage access, public Realtime approval delivery, and source deletion. Run it before an event: it temporarily changes moderation/pause settings and restores the original values in cleanup. It uses the private local admin access file and never prints its password.

The Supabase security advisor reports zero errors. Its leaked-password-protection warning remains because that feature requires Pro or above; no plan change was made. See [password security](https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection).

## Assets

The Nera logo was supplied by the project owner and is used unchanged with transparency. Manrope by Mikhail Sharanda (SIL Open Font License; see `public/fonts/OFL.txt`). Bundled preview photographs are from [Unsplash](https://unsplash.com/license); source identifiers are recorded in `scripts/download-assets.mjs`. They are illustrative preview content, not actual guest submissions. No runtime photo/font CDN is required.
