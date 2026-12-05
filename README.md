# Media Control + Inbox: Even Hub app for the G2 (v2)

Two sections: **Media** (what's playing, with controls) and **Inbox** (all your communication-app
notifications in one list, with a popup when a new one arrives).
It talks to the **Even Media Bridge v2** Android companion over `ws://127.0.0.1:8765`.

## Controls (G2 temples and R1 ring)
| Where            | Tap            | Swipe up / down      | Hold                | Double tap |
|------------------|----------------|----------------------|---------------------|------------|
| Media            | play / pause   | next / previous      | volume mode on/off  | go to Inbox |
| Inbox list       | open message   | move selection       | dismiss selected    | go to Media |
| Inbox, open msg  | back to list   | previous / next msg  | dismiss it          | go to Media |
| New-message popup| open it        | closes popup first   | closes popup first  | closes popup first |

- The last two rows of the Inbox list are **[ Clear all ]** and **[ Exit app ]**: select one with a
  swipe and tap it. This is the reliable way to exit, since long press can be claimed by the OS.
- Dismissing/clearing here also dismisses the notification on the phone, and dismissing on the
  phone removes it here.
- `*` after a name means unread. Emoji are stripped (the glasses font probably can't draw them).
- Tunables (popup on/off and duration, line width, rows per screen) are at the top of `src/main.ts`.

## Setup
1. Install Node.js and the Even Hub CLI + simulator (docs: "Install Even Hub tooling").
2. `npm install`
3. Copy `.env.example` to `.env` and paste the URL from the Android bridge app
   (it looks like `ws://127.0.0.1:8765/?token=...`).
4. Change `package_id` in `app.json` to your own reverse-DNS id
   (check it with `evenhub pack app.json dist -c`).

## Try it without the phone bridge (simulator)
    npm run dev
    evenhub-simulator "http://localhost:5173/?mock=1"
`?mock=1` feeds a fake player and fake notifications (a new one arrives after 10 s) so you can
check layout, the popup and gestures.

## Try it on the real glasses (QR sideload)
    npm run dev
    evenhub qr --url "http://<YOUR-LAPTOP-LAN-IP>:5173"
Scan with the Even Realities app (developer mode). The bridge app must be running on the
same phone. The app also shows a settings page where you can paste the bridge URL instead
of using `.env` (stored on the phone).

## Package for a private build
    npm run pack        # builds, then writes media-control.ehpk
Install it as a private build through the developer portal (docs: "Private Testing").
Note: the bridge token is baked into the .ehpk if you set it in `.env`; that's fine for
a private build, but don't publish a package containing your token.

## Known unknowns to verify on your phone
- Whether the app.json network whitelist needs the `ws://127.0.0.1:8765` form used here.
  If the connection never succeeds in a packaged build, open the WebView inspector
  (Even Realities app > developer menu) and look for a `(blocked)` request.
- Whether Android suspends the WebView when the phone locks. The app reconnects on return
  and has a 15 s dead-connection watchdog.
- `MAX_CHARS` (line clipping) is a guess for the 576x288 font; tune it on hardware.

## v0.3: friendlier settings page and themes
The page you see on the phone (not the glasses display) now has a plain-language status
(green/amber/red), three-step connect instructions, and an Appearance choice:
Follow my phone, Light, Dark, or Terminal (black background, green text, monospace).
The G2 display itself is a single green on black, so it has no colour options.

## Getting the .ehpk without installing anything
Push this folder to a GitHub repo. The workflow in `.github/workflows/build-ehpk.yml` installs
the Even Hub CLI, builds the app and runs `evenhub pack`. Download `media-control.ehpk` from the
run's Artifacts (or from Releases if you start the workflow by hand and type a version).
Optional: add a repository secret called `BRIDGE_URL` (your connection address) to bake it in;
otherwise paste it on the app's settings page.
Remember to change `package_id` in `app.json` to your own id first.
