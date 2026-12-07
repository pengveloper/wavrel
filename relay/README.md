# Wavrel Relay (Android)

[한국어](README.ko.md)

Wavrel Relay carries Wavrel's alerts and lens apps from your PC to an Android phone and on to
Rokid glasses. When something happens, you read it on the lens without going back to the PC:
motion starting on a link, a device entering a room, the outcome of each pass in a validation walk.
Lens apps on the PC keep a card up between alerts: a board of the rooms, a focus timer, a
teleprompter, a model's answer.

```
 PC: Wavrel ── Wi-Fi, MQTT ──▶ Phone: Wavrel Relay ── Rokid CXR-L ──▶ Hi Rokid app ── Bluetooth ──▶ Rokid glasses
   lab/out/notify (alerts)          phone notification                                    green on black
   lab/out/hud (lens cards)
```

The phone only listens. It never publishes to the broker, and the desktop app refuses alerts from
any client but itself (T-HUB-010), so the relay cannot be used to fake an alert.

| Unfolded (Galaxy Fold inner screen proportions) | After a wrong password |
|---|---|
| ![The relay on an unfolded screen: lens preview with a simulated alert, the PC, phone and glasses path, recent alerts and settings](../docs/screenshots/relay/unfolded-en.png) | ![The relay after a wrong password, with the retry button and the reason](../docs/screenshots/relay/phone-en-wrong-password.png) |

Screenshots from the CI emulator run against the desktop app's broker.

## Status

| | |
|---|---|
| Built and unit tested | Every push, in the `relay` workflow (T-REL-001 to T-REL-017; T-REL-008 and T-REL-013 retired with the move to CXR-L 1.1) |
| Against the desktop app's broker | Every push, in an Android 15 emulator: wrong password, connect through a pairing link, alert on screen and as a notification, simulated values labelled, Korean, unfolded layout |
| On a real phone with the PC app | Not run yet (OPERATOR_REQUIRED) |
| On Rokid glasses | Not run yet (OPERATOR_REQUIRED). The relay uses Rokid's public CXR-L SDK through the Rokid companion app, the path Rokid offers phone apps for Rokid Glasses and Rokid Glasses 2: CXR-L 1.1.2, built against the typed API Rokid documents at developerdoc.rokid.com |

## Install

Android 12 or later (Rokid's CXR-L SDK needs it).

1. On the phone, open
   [Wavrel-Relay.apk](https://github.com/pengveloper/wavrel/releases/latest/download/Wavrel-Relay.apk)
   from the latest release (also linked on [wavrel.com](https://wavrel.com/en/#get)). No GitHub account needed.
2. Open the downloaded file. Android asks once to allow installs from that app (Chrome, Files and so on).
3. Release builds are signed with the project's own key, so a newer release installs over the old
   one and keeps its settings. A test build from the relay workflow (`wavrel-relay-debug-apk`) uses a
   different key: uninstall it before installing a release, and the other way round.

## Connect to the PC

The quick way, with the phone and the PC on the same Wi-Fi:

1. On the PC, open Wavrel, press **Hub** at the top right and, under **Connect a phone**, press
   **Show QR code**. (The Glasses view has the same button while no phone is connected.)
2. Scan the code with the phone's camera. With the relay installed, it opens and asks once whether
   to connect to that PC; press **Connect**. The address and the password go in and the relay
   starts. Without the relay, the code opens wavrel.com/pair, which installs it first; then scan
   again.

The code holds the hub password, so the PC shows it only when asked and hides it after a minute.
The values sit after `#` in the link: they go from the camera to the relay and never reach the
website. When the PC has more than one address, the relay picks the one on the phone's own network.

By hand: the **Hub** panel also lists the Host address, the port and the password. Enter the
address and the password in the relay and press **Start relay**.

If Windows asked about the firewall when the broker first started, private networks must be
allowed. To check the path, press **Send a test alert** in **Rules** on the PC: it appears in the
relay and as a phone notification.

The relay stops after one wrong password instead of retrying, because the broker blocks an
address for a minute after five failed logins.

## Connect the glasses

1. Install **Rokid AI** (mainland China) or **Hi Rokid** (elsewhere), **version 1.11.0 or later**,
   and connect your glasses in that app, as Rokid describes. The app has to show the glasses as
   connected: pairing them only in the phone's Bluetooth settings is not enough. That app keeps the
   Bluetooth link to the glasses and has to keep running, so set its battery use to Unrestricted
   (on Samsung: Settings → Apps → the app → Battery), and the relay's too.
2. In the relay, press **Allow in Rokid AI** (or Hi Rokid). The Rokid app asks once whether Wavrel
   Relay may use the glasses and their camera; answer yes. No Rokid developer account, key or
   licence file is needed on this path. Rokid's SDK binds Rokid AI by default and remembers Hi Rokid
   only until the relay restarts, so with Hi Rokid as the only companion app the relay points the
   SDK at it again before each connection (logged in the diagnostics).
3. Press **Show a test on the glasses**.

The approval is kept (sealed) on the phone and reused when the relay starts. **Forget approval**
removes it; the next connection asks again.

Under the buttons, **First connection** ticks six steps as each one works (the Rokid app, the
approval, the connection, a screen on the lens, the PC hub, a lens card from the PC) and says what to
do next. Once the relay is connected to the hub, it also tells the PC how the glasses are doing
(`lab/in/glass`, see [NOTIFY.md](../docs/NOTIFY.md)), so the PC's Glasses view shows the state, the
battery and whether the card reached the lens, and **Check connection** there tests the whole path.

If something does not work, **Copy diagnostics** copies the relay and Rokid app versions, what the
SDK says about the Rokid app and the glasses, and the last 80 events (approval asked and answered, connection, sessions, screens,
camera, hub). It leaves out the hub address, password, approval and anything about the glasses'
identity, and masks MAC and IP addresses and tokens.

Even before that, Hi Rokid can show phone notifications on the lens. Turn on notifications for
Wavrel Relay in Hi Rokid and every Wavrel alert the phone shows also appears on the lens as about
two lines of text.

Relay 0.9 and earlier used Rokid's CXR-M SDK, which needs a per-device licence file that Rokid
issues only to business accounts. Relay 0.10 drops that path and removes the saved licence, client
secret and Bluetooth details on first start. Relay 0.10.2 moves from CXR-L 1.0.4 to 1.1.2, which
asks for scoped permissions and needs the newer Rokid app; an approval saved by 0.10.0 or 0.10.1 may
have to be given again.

### What the lens shows

One card at a time, green on black (black is clear on a waveguide display), laid out for Rokid's
480 × 380 display. CXR-L 1.1 fixes the screen's layout when the session opens and then only changes
what is on it, so every card uses the same five lines: a top line with a marker, the app and the
time, a thin rule, the title, the main block and, under another rule, the footer. A new card is only
new text, which keeps the lens from flashing. With nothing to show for a minute, the relay closes
the session so the glasses go back to their own screen, and the next card opens it again.

| Card | Used by | Looks like |
|---|---|---|
| `status` | Room board | Up to five "label · value" lines |
| `text` | Teleprompter, captions, a model's answer | Up to six lines |
| `big` | Focus timer | One large value; its bar of 20 cells leads the footer |
| alert | Every alert | `▲` for attention, title, body, where the values came from |

A lens app's card stays up until the app replaces or clears it. An alert is shown over it for the
alert's `ttl` and then the card comes back. Only the texts that changed are sent (a timer counting
down changes one line). Rokid's own assistant can take the
screen; the relay puts its card back when the screen is free again. Format:
[docs/NOTIFY.md](../docs/NOTIFY.md#lens-cards-labouthud).

## Ask the PC out loud

With the PC connected, "Ask the PC out loud" opens the phone's own voice input. What you say goes
to the PC as one question on `lab/in/ask`; in the Wavrel desktop app's Models view, turn on
"Answer questions from phone and glasses" and pick a model. The model answers in under 80
characters, and the answer comes back as an alert: on the phone and on the glasses, labelled
"PC model". The relay records nothing itself; the phone's voice input does the listening.
Format: [docs/NOTIFY.md](../docs/NOTIFY.md).

## Captions and the glasses camera

Two buttons work with lens apps in the desktop app's 안경 (Glasses) view:

- **Turn on captions** runs the phone's own speech recognition, sentence after sentence, and sends
  what it hears to the Captions app on `lab/in/caption`. The PC shows it on the lens and, with
  translation on, adds the chosen model's translation under each sentence. The relay needs the
  microphone permission for this, keeps the screen on while captions run, and stops them when the
  screen closes (Android allows the microphone only in the foreground). No audio is kept.
- **Ask with the glasses camera** asks for a spoken question, takes one picture with the glasses
  camera through Rokid's SDK, shrinks it to fit the hub's 64 KB message limit, and sends both on
  `lab/in/look` to the Look and ask app, which hands them to a picture-reading model on the PC.
  The answer appears on the lens.

## What to check on the device

These are open until someone runs them and records the result in
[EVIDENCE-P1](../evidence/EVIDENCE-P1.md):

1. Phone and PC: the test alert arrives within a second and the phone notification appears.
2. Wrong password: the relay says so and does not lock itself out.
3. Glasses: the Rokid app asks once, and the relay connects with the approval after a restart.
4. Each card (status, text, big, alert) appears, Korean text and the `■□` bar render, and nothing is cut at the edges of Rokid Glasses 2's 480 × 380 display.
5. A timer counting down updates in place rather than flashing; an alert shows over a card and the card comes back.
6. With the phone locked for 30 minutes, alerts still reach the glasses.
7. Rokid's assistant ("Hi Rokid"): the relay's card comes back after the assistant closes.
8. Ask the PC out loud with a model running in the desktop app: the answer reaches the phone and the glasses, labelled "PC model".
9. Without approval, Hi Rokid's notification forwarding shows the relay's phone notifications on the lens.
10. Captions reach the PC within a second of each sentence; a glasses picture arrives and is answered on the lens.
11. The first-connection checklist ticks every step; the PC's Glasses view shows the battery and "on the lens", and Check connection reports the card within a second.

## Privacy and security

- Everything stays on the local network. The relay refuses public addresses before it tries
  them, matching the broker's own rule. A host name is resolved first and the password goes
  only to a local address it resolves to.
- The broker password and the Rokid app's approval token are sealed with an AES-GCM key held in
  the Android Keystore. Backups are off for this app.
- The relay asks for no Bluetooth or location permission: the Rokid app owns the link to the
  glasses. The relay writes no log files; the events behind Copy diagnostics stay in memory, are
  masked as they are kept, and leave the phone only if you copy them.
- The glasses status it sends to the PC holds the state, battery, worn or not, and the last card's
  id, with no name, serial or address of the glasses.
- Simulated or replayed values are labelled on the phone and on the lens, as the alert format
  requires.

## Build from source

JDK 17, Gradle 8.14 and the Android SDK (platform 35):

```sh
cd relay/android
gradle testDebugUnitTest assembleDebug
```

The Rokid SDK version is `rokidCxrLinkVersion` in `gradle.properties` (1.1.2, the version Rokid
recommends). The workflow log lists the versions Rokid's repository offers.
[RokidLink.kt](android/app/src/main/java/com/wavrel/relay/RokidLink.kt) follows Rokid's CXR-L 1.1
guide: check the Rokid app's version, ask for permission, create a custom-view session with the
screen's layout, connect, wait for `onSessionStarted`, then send only what changed.

## Third-party code

| Component | Licence |
|---|---|
| Eclipse Paho MQTT client 1.2.5 | EPL-2.0 or EDL-1.0 |
| Gson | Apache-2.0 |
| Rokid CXR-L SDK | Rokid's terms. Downloaded from Rokid's Maven repository at build time and not stored in this repository |
