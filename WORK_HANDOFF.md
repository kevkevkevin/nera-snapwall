# SnapWall work handoff

## Current state

- Functional single-event MVP implemented in this selected local folder.
- Source is published on `main` at https://github.com/kevkevkevin/nera-snapwall. The production routing fix was verified at functional release `7a2a026f6aab6724857e3367936efe3073987315`; documentation-only updates may follow.
- Vercel project `nera-snapwall` is deployed at https://nera-snapwall.vercel.app in `kevins-projects-1524bd04`. The approved server key and rate-limit salt are saved as non-revealable Secret variables scoped to Production. Identity verification is complete.
- Supabase is connected to `nwrrakbubrkoxyaihycb` (`nera-snapp-wall`, Tokyo). The user subsequently authorized setup after initially deferring it.
- The live schema, private Storage bucket and Realtime publication were applied through the signed-in project dashboard because the Supabase connector lacks access to this organization. Remote SQL matches `supabase/schema.sql`; it was applied in the SQL editor, not through migration history.
- Ignored `.env.local` has the project URL, publishable key, existing server secret key and generated stable rate-limit salt. Demo mode is disabled. No credential is embedded in browser code.
- The designated administrator is provisioned in Auth and `admin_members`. Generated credentials are in ignored `.local/ADMIN_ACCESS.txt`; no email was sent. Public and anonymous Auth signups are disabled.
- Local preview has persistent real uploads and all admin workflows. It is blocked in Vercel runtime.
- Three HTML entry points: `index.html`, `camera.html`, `admin.html`.
- Nera branding uses the owner's exact transparent logo, primary `#f8ef2c` and secondary/button `#131422`. The display has no QR or guest camera link; contributions use the separately shared `/camera.html` URL. Link sharing is not authentication.
- Setup and deployment instructions are in `README.md`; `.env.example` contains all configuration names.

## Architecture decisions

- Vite multi-page frontend, framework-free JavaScript, locally bundled GSAP, font and preview photos. QR generation and its dependency were removed at the owner's request.
- One Vercel catch-all Node API, shared with the local Vite middleware development server.
- Supabase publishable client for Auth/Realtime; isolated service client in server modules only. Public configuration is runtime-loaded, so secrets never enter the Vite build.
- Explicit `admin_members` authorization rather than user-editable metadata or mere authentication.
- All bucket contents private. Only approved image URLs are served to public clients; pending previews require an admin request.
- Canvas compression plus independent Sharp validation/re-encoding and metadata stripping.
- Atomic service-only quota RPC; no security-definer functions. HMAC keys avoid storing raw IPs.
- Upload finalization reads event configuration under row lock and verifies reset generation. Reset tombstones rows before Storage cleanup and is recoverable after a failed cleanup.
- Realtime triggers authorized refetches. SSE in local mode; 10-second reconciliation in both modes.
- The wall serializes incoming photos with GSAP and removes deleted photos from its queue. Up to 12 Polaroids are visible; the latest 500 approved moments are reconciled. Admin/export pagination includes all non-deleted rows.
- Local preview inspiration images are explicitly marked and disappear after a real guest upload. They are never database records or exports.

## Validation log — completed

- `npm test`: **16/16 passed**, covering the HTTP backend, schema/RLS, quotas, moderation, resets, and production client/configuration.
- `npm run build`: **passed**, producing all three HTML entry points and bundled assets in `dist/`.
- `npm audit --json`: **zero known vulnerabilities** after installing patched pinned packages.
- Real local server: wall, camera, admin and bundled photo asset returned HTTP 200. Requests for `.local/state.json`, server source and SQL source returned HTTP 403.
- HTTPS server on a temporary test port: `camera.html` returned 200 with TLS certificate validation enabled using a scoped test CA. No system certificate trust was changed. This verifies TLS startup, not a physical phone's camera permissions.
- Browser: admin sign-in, setting moderation, guest photo selection, confirmation, upload success, live showcase arrival, ZIP export completion feedback and sign-out were observed.
- Browser: camera page visually inspected at a 390 × 844 mobile viewport. Temporary viewport override was reset.
- Browser: corrected an intrinsic grid sizing bug that overflowed the 16:9 wall; layout bounds verified within the display area.
- The browser download watcher stalled; a direct click subsequently produced the export completion notice without JavaScript errors. The downloaded archive file was not inspected through that watcher.
- Fixed a Node 20 production-client initialization issue by adding an explicit server-side WebSocket transport; regression test passes.
- One test guest photo (a bundled public inspiration photo) is retained in local preview to demonstrate the real upload path. Moderation was restored to its default disabled state after testing.
- Development servers were stopped after QA. Start with `npm run dev` when continuing.

## Remaining setup / verification

1. Start locally with `npm run dev` and use the generated admin credentials.
2. Open https://nera-snapwall.vercel.app/ on the display and privately share https://nera-snapwall.vercel.app/camera.html with selected contributors.
3. Test camera permissions, switching and orientation on physical iOS and Android devices over trusted HTTPS.

## Live Supabase validation — 2026-12-13

- Confirmed the new project was healthy and initially had no app tables, buckets, Realtime tables, or Auth users.
- Verified RLS on all four tables, private JPEG-only 4 MiB bucket, seeded event, and `events` / `photos` in `supabase_realtime`.
- Verified browser INSERT privileges and server-only RPC execution are denied.
- `scripts/smoke-supabase.mjs`: **passed** real Auth sign-in / admin membership, public access rejection, validated pending upload, private pending image access, signed admin preview, approval delivered over a public Realtime WebSocket, public wall state, and origin Storage deletion. Synthetic test files were removed and original event settings restored. Deleted metadata tombstones remain intentionally hidden by RLS.
- The initial test exposed CDN caching of already-fetched signed URLs after source deletion. Uploads now set `cacheControl: '0'`; deletion checks use the Storage origin. CDN invalidation remains asynchronous and is documented in README.
- `npm test`: **16/16 passed**; `npm run build`: **passed** after configuration.
- Scanned built frontend assets for the actual server secret: absent. HTTP requests for `.env.local` and `.local/ADMIN_ACCESS.txt` return 403.
- Browser wall reached its live connected state with no JavaScript errors.
- Security advisor: **0 errors**, leaked-password-protection warning requires Pro or above. No billing or plan change was made. Remediation reference: https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection
- One-time key entry used a nonce-protected loopback form, saved the credential without logging its value, then shut down. The clipboard was cleared.

## Scope and constraints

- Hosted Supabase Auth / Storage / Realtime and the Vercel HTTPS deployment are verified. Physical cross-device camera testing remains for the user's devices.
- ZIP export is generated in browser memory; use a desktop for large libraries.
- Replaced branding objects are retained; periodically remove unused objects in Supabase Storage.
- Reset keeps branding/settings, requires pause + typed confirmation, and leaves the wall paused.
- This MVP has one event, with no guest authentication, billing, multi-event tenancy, retention scheduler or machine moderation.

## Vercel deployment — 2026-12-14

- User explicitly approved transfer of the existing Supabase server key and rate-limit salt to Vercel encrypted Production variables. Both were imported as Secret values, excluding Preview.
- The first configured deployment reached Ready, and public config/state returned HTTP 200 with the correct HTTPS public URL. Private credential paths returned 404, and public responses contained no server key.
- Production smoke testing exposed a nested API routing issue: the original filename-based catch-all did not match `/api/admin/session`. Replaced it with one explicit `api/snapwall.js` function plus `/api/:path*` rewrites. The router accepts preserved or rewritten request URLs.
- Added buffered binary request-body support for serverless runtimes and regression tests for nested routing/authorization and parsed binary uploads.
- Local regression suite: **18/18 passed**. Production build: **passed**.
- Corrected deployment `dpl_2mQzB2eSREGFdAzbuTWtN9d1ZqUW` reached Ready and became Production. Git pushes to `main` trigger Vercel deployments automatically.
- `SMOKE_APP_URL=https://nera-snapwall.vercel.app node scripts/smoke-supabase.mjs`: **passed** the full production Auth / admin authorization / validated upload / private pending preview / Realtime approval / wall state / Storage deletion flow. Original moderation/pause settings were restored, and the synthetic test image was removed.
- Browser verification: wall is live, QR link is exactly `https://nera-snapwall.vercel.app/camera.html`, and the camera page loads the event branding and Enable camera button with no JavaScript errors. Camera permissions policy allows same-origin access. Physical camera hardware was not activated by the agent.
- Public config contains the correct production URL and no server key. Private environment and local credential paths return 404 in production.
- Supabase Dashboard session expired during optional Auth redirect configuration. Password sign-in does not use those redirects; the production API base URL and QR destination are configured independently.

## Nera branding and expanded wall — 2026-12-14

- Bundled the supplied 350 × 95 transparent PNG unchanged. All three pages use it by default; admin custom logos still override it.
- Applied yellow `#f8ef2c` and navy `#131422` across the wall, camera and admin interfaces. Updated the live event accent to yellow while preserving photos and operational settings.
- Removed the public QR/sidebar, camera invitation and QR generation package. The camera remains at `/camera.html` for direct sharing; no guest authentication was added.
- Replaced the display hero/sidebar with a full-width collage and compact header/footer. Reduced Polaroid rotation and adapted grid density for up to 12 visible photos. Upload queues, moderation, Realtime and admin controls remain intact.
- `npm run build`: **passed**. `npm test`: **18/18 passed**.
- Browser QA: exact logo loaded, no QR or camera link on the display, no vertical overflow at 1280 × 720, collage stage 617 px high (about 86% of the screen). Mobile camera branding checked at 390 × 844, with navy primary buttons. Temporary viewport override was reset.
- Functional release `c06118e788e0b44aa98df2735419d058584a8f83` was pushed to GitHub. Vercel deployment `dpl_79bwbT7dRfa3m1NmdxK3hwNPE5TR` reached Ready and became Current Production.
- Verified the production wall and direct camera URL load Nera branding without JavaScript errors. The wall reports live connectivity, both exact brand tokens are present, the logo loads at its original 350 px width, and there is no public QR/camera invitation. Physical phone camera validation remains with the user's devices.

## Smaller collage photos — 2026-12-14

- Reduced each collage Polaroid to 78% of its grid cell, centered with a 340 px width / 390 px height ceiling. This also prevents a single submission from expanding into an oversized card while preserving the full display canvas and showcase animation.
- Production build passed. Browser preview at 1280 × 720 confirmed the smaller centered photo, full-size wall canvas and no vertical overflow. Publish through the existing GitHub → Vercel pipeline.

## Stable collage refreshes — 2026-12-14

- Investigated photos disappearing/reappearing during the ten-second state reconciliation. Confirmed the live image `src` changed for unchanged photo IDs as each state response generated fresh signed URLs. Rendering also appended every existing card again on every refresh.
- Added `src/wall-rendering.js` to preserve already decoded images and in-flight requests for immutable photo IDs. A failed image retries with the newest signed URL and clears its unavailable styling after loading. Retaining a decoded image does not require its old URL to remain unexpired; fresh cards and retries use current signed URLs.
- Reconcile DOM order only when a card actually changes position, preserving settled card animations during routine updates. New-photo showcase, removal/reset reconciliation, polling and Realtime remain active.
- Added four regression tests for signed-URL churn, slow requests, failed-image recovery and insertion/reordering. `npm test`: **22/22 passed**. `npm run build`: **passed**.
- Browser verification against real Supabase data through the local fixed frontend: both existing photos retained their image sources, remained fully loaded at opacity 1 across multiple reconciliation cycles, and the wall stayed live without JavaScript errors. No guest photos or event settings were changed.

## Top Chef artwork and clean photo frames — 2026-12-16

- Removed generated photo captions and hearts from collage cards and the large showcase frame. Photo frame borders are even on all sides. The stable-image reconciliation fix remains in use.
- Prepared the owner's cooking backdrop and Top Chef logo using the built-in image editing tool: separated baked-in corner marks from the background, exported the logo with real transparency, and optimized all shipped assets. See `docs/EVENT_ASSETS.md` for exact prompts, outputs and reproducible compression commands.
- Added the event logo centered in the wall and camera headers, using exactly the Nera logo's rendered width at each breakpoint. Dark event artwork appears on both pages, with light readable text and navy/yellow controls.
- Desktop and phone backgrounds use 34 KiB / 12 KiB WebP files selected by media-specific CSS/preloads. The logo is a 21 KiB, 300 × 200 transparent PNG. Mobile uses a fixed pseudo-element background instead of fixed background attachment.
- `npm test`: **22/22 passed**. `npm run build`: **passed**. Browser QA checked a 1280 × 720 wall, a 390 × 844 camera/wall, and a 320 px camera. Verified no captions/hearts, centered equal-width logos, no horizontal overflow, no vertical overflow on the mobile wall, and no JavaScript errors. Temporary viewport overrides were reset.
- Camera hardware integration and the previously discussed overlap/carousel mode remain discussion-only; this release implements the artwork/caption request.

## Automatic square carousel above nine photos — 2026-12-16

- Added `src/photo-carousel.js` and a separate carousel viewport. Nine or fewer settled photos keep the collage; more than nine switch to one horizontal row of square image tiles moving left to right. The row cycles through the latest 500 approved photos instead of limiting the collection to 12. Queued uploads join after the showcase finishes.
- Animation translates one track and recycles off-screen tiles. Two left-side buffers give upcoming images time to load. Geometry responds to the display size; a 1280 px test used seven tiles and a 390 px phone used five, even with 500 photos. Collection updates preserve the current sequence and loaded images; removed photos are reconciled and reducing the count tears down the carousel.
- Reduced-motion users get a keyboard-focusable, manually scrollable square row with lazy-loaded images. Animation pauses behind the new-photo showcase and while the document is hidden; long background pauses cannot cause large jumps.
- Added regression coverage for the 9/10 boundary, viewport geometry, rightward travel, wraparound continuity, background resume, image reuse and unique photo sequences after resizing. The existing upload/auth/RLS tests remain in the suite.
- Isolated browser QA used synthetic public sample photos and loopback fixture controls without accessing live database/storage data. Verified 9 → 10 transition, 1:1 image frames, rightward movement, desktop/mobile bounds, a bounded 500-photo collection, and no JavaScript errors.
- Reduced the fixture from 500 to nine photos: the collage returned with all nine cards, the carousel hid, and all recycled tiles were removed. The temporary mobile viewport override was reset.
- Camera hardware integration and an admin-selectable overlap/grid toggle remain discussion-only. This release implements the newly requested automatic carousel rule.

## Carousel autoplay and browser compatibility — 2026-12-17

- User clarified that all browsers showed a scrollbar and required manual movement. This is the exact prior reduced-motion branch: OS/browser motion preferences disabled autoplay and applied `manual-carousel`. The event wall now always starts automatic playback, with half-speed movement under reduced-motion preferences and an explicit pause/play button. Pausing keeps the current tiles and position; no scrolling is required.
- Reproduced a separate empty-row failure in an isolated browser fixture with `ResizeObserver` unavailable. Added resize/orientation/visual-viewport fallback listeners, removed `Array.at` and `replaceChildren` dependencies from the controller, and added `100vh`/edge-position CSS fallbacks for older viewport implementations.
- Fixed cached-document restoration: `pagehide` now clears the destroyed carousel reference, and persisted `pageshow` reconnects updates and recreates the row. Foreground visibility changes remeasure geometry and reset frame timing.
- Added actual controller tests with a minimal DOM and missing newer APIs. `npm test`: **31/31 passed**. `npm run build`: **passed**.
- Browser fixture checks: legacy API failure before/after, autoplay with reduced motion forced on, no horizontal scrollbar, pause freezes the same row and play resumes it, simulated persisted pagehide/pageshow recreates a moving row, and 390 × 844 square mobile layout with no page overflow or JavaScript errors. Temporary viewport override reset.
- A separate native Chrome tab loaded the legacy fixture with a populated row and pause control, then was closed. Motion assertions use the page-scoped browser controller; no claim of physical Safari/Firefox device coverage. The local fixture does not access Supabase or modify guest data.

## Latest photo stack and explicit carousel playback — 2026-12-17

- Replaced the automatic photo-count switch and timed showcase with the requested default latest-photo view. A large centered square frame preserves the original photo proportions; up to three older frames sit underneath. New approved photos arrive over the stack with the admin-selected float, zoom or slide entrance, then remain visible until another photo arrives.
- The wall's Play button explicitly switches to the moving square carousel at any photo count. Pause switches back to the latest approved photo immediately, including photos submitted while the carousel was playing. These controls only affect that display; the admin submission-pause control remains separate. A full page reload returns to the stack view.
- Added `src/wall-state.js` for bounded display history, oldest-to-newest burst queues, deletion/reset reconciliation and view transitions. Added `src/photo-stack.js` for keyed frames, decoded-image entrances, animation cancellation and responsive sizing with resize fallbacks. Existing immutable-image URL reuse prevents periodic polling from blinking/reanimating settled photos.
- Removed the unused spotlight-duration control from the admin form; the existing database field is retained for compatibility. No database, Storage, environment or guest camera changes were needed.
- `npm test`: **36/36 passed**. `npm run build`: **passed**. The new state coverage checks burst ordering, bounded history, URL renewal, play below ten photos, latest-photo selection on pause, queue cancellation, deletion and reset.
- Isolated browser fixture verified new arrivals layering over the old photo, bounded four-frame history, rightward carousel motion, direct arrivals while playing, pause selecting the newest photo, smooth pause entrance, 1:1 mobile tiles and no page overflow at 390 × 844. Also verified both views with ResizeObserver/Array.at unavailable and no JavaScript errors. Temporary viewport override reset. No live guest data or event settings were changed during these checks.

## Landscape photos in both wall views — 2026-12-17

- Changed the centered stack and carousel from square to 16:9 landscape frames. Stack sizing fits both available width and height, with a 1200 px width ceiling. Carousel geometry now tracks separate width and height, including shallow-screen bounds.
- Kept the full photo visible without stretching, using contain fitting inside the landscape image area. The white frame uses an outer outline so padding does not alter the image's 16:9 ratio. Original uploads and the camera capture flow are unchanged.
- Updated carousel geometry/resize assertions. `npm test`: **36/36 passed**; `npm run build`: **passed**. Isolated browser QA verified rendered 16:9 frames in both views on desktop and at 390 × 844, continuing rightward playback, no page overflow and no JavaScript errors. Viewport override reset.

## Landscape camera and edge-to-edge photo fill — 2026-12-17

- Made the guest camera container and confirmation preview 16:9. Requested an ideal 1920 × 1080 camera stream while accepting device fallbacks. Compacted the camera permission placeholder so its Enable camera button fits on small phone screens.
- Changed stack, carousel and confirmation image fitting to cover, removing the black bars for photos with different proportions. Images fill from the center without distortion; stored photos and downloads retain the original proportions.
- `npm test`: **36/36 passed**; `npm run build`: **passed**. Isolated browser QA verified desktop, 390 px and 320 px camera framing, visible Enable camera controls, no horizontal overflow, photo-picker compression → 16:9 confirmation → Retake, filled images in both wall views and continuing carousel playback. No JavaScript errors. Viewport override reset; physical camera permission/hardware checks remain for the event devices. No live photos were uploaded or changed.

## Fire Up Your Talent slogan — 2026-12-17

- Updated the live event name through the existing authenticated admin settings API to `Fire Up Your Talent!` and verified it in public wall state. The Supabase connector did not have project access; no permission changes were made.
- Applied the slogan to wall fallback text, the camera's main heading, local defaults and the fresh-project SQL seed. The camera uses the same saved event name as the wall, with `NERA TOP CHEF` as its eyebrow. The default heading retains its line break and accent styling during routine state refreshes.
- `npm test`: **36/36 passed**; `npm run build`: **passed**. Local browser checks confirmed the exact slogan on both pages, preserved camera accent styling, no mobile horizontal overflow at 390 px and no JavaScript errors. Temporary viewport override reset.

## Bottom wall controls and raised photos — 2026-12-17

- Moved Play/Pause, dashboard and fullscreen controls into a centered bottom toolbar. Desktop keeps status and photo count on either side; phone layouts place controls in a separate bottom row with 40 px buttons.
- Moved the Top Chef logo beside Nera at the upper left of the wall, keeping the camera header layout. Shortened the wall header, aligned the latest-photo stack toward the top and raised the carousel row. All 16:9 photo sizing, fill and animation behavior remains active.
- Browser QA verified desktop positioning, both views and working Play/Pause controls at 390 px and 320 px, no page overflow, and no JavaScript errors. At 1280 × 720 the settled front photo moved from about y=148 to y=117. Corrected mobile header flex alignment so both logos stay at the left. Temporary viewport overrides reset. Production build passed; no application logic or guest data changes.

## Higher-quality Sony capture and image encoding — 2026-12-17

- User confirmed a Sony α7S III connected to a laptop through native USB Streaming. Verified Sony's current guide: 4K/1080p require a suitable USB 3 cable/port; USB 2 forces 720p. The app now requests up to 3840 × 2160 and displays the actual received video dimensions. This captures a video frame, not a camera-card still file.
- Added shared `src/photo-quality.js`. Canvas starts at 96% JPEG with high-quality resampling, tries 93%/90% if needed, then reduces dimensions from the original source only when necessary to fit a 3.8 MiB target. Server JPEG starts at 95%, full 4:4:4 color, progressive encoding and sRGB; adjusts quality/resolution as needed to keep the existing private 4 MiB storage cap. Validation, rate limits, metadata stripping, no-upscaling and original proportions remain enforced.
- Added `supabase/photo-quality.sql`: transactionally expands photo dimension constraints to 3840 and adds `events.photo_max_edge`, default 3840. Fresh schema includes this field. Config/upload routes read the setting; a legacy database without it safely stays at 1600 with higher JPEG quality. No environment change or additional credential is needed to enable 4K after applying SQL. Existing stored images cannot regain lost detail.
- Increased the stack's image decode grace period to 15 seconds so larger files keep the previous photo visible while loading. Added a preparation status while Canvas encodes the photo.
- `npm test`: **43/43 passed**, including full HTTP 4K upload/readback, legacy-limit compatibility, real JPEG output color/orientation/privacy, detailed-image size fallback and SQL upgrade/data/RLS preservation. Production build passed.
- Isolated browser QA used a synthetic 4K canvas stream, no physical camera or Supabase data. Capture → confirmation → upload → wall preserved 3840 × 2160 with a 2,110,156-byte 4:4:4 JPEG. A detailed 2800 × 2000 photo-picker sample also uploaded successfully and stored at 3,832,361 bytes. Source-resolution badge fits at 390 px; no JavaScript errors; viewport reset. Fixtures and images are ignored under `.local/`.
- **Production activation pending:** Supabase connector rejects project access, and the current browser account only has an unrelated project. Prepare/deploy the compatible encoding improvements, then have the user sign in to the Supabase account owning `nwrrakbubrkoxyaihycb` and apply the reviewed SQL upgrade. Verify `/api/config.photoMaxEdge` is 3840 afterward and test a fresh synthetic high-resolution upload with cleanup. Do not claim production 4K is enabled until that verification passes.
