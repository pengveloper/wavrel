# Alert channel for glasses and phones

Wavrel can say what it sees in one short sentence at a time, on one MQTT topic.
A receiver (an app for smart glasses, a phone, anything that speaks MQTT) subscribes to that
topic and shows the title and body. It needs to know nothing about ESP32 firmware.

Status: the sending side is covered by automated tests. A receiver for Android phones and Rokid
glasses is in [relay/](../relay/README.md). It is built and unit tested in CI but has not yet run
on a phone or on glasses (OPERATOR_REQUIRED).

Besides alerts, the desktop app's lens apps keep a card on the glasses on a second topic
([lens cards](#lens-cards-labouthud)), and the phone can send captions and pictures back
([captions and pictures](#captions-and-pictures-from-the-phone)).

## Topic

| | |
|---|---|
| Topic | `lab/out/notify` |
| QoS, retain | 0, not retained. An old alert shown late would be misleading |
| Who may publish | On the embedded hub only the app. Devices can subscribe but a publish from a device is refused (T-HUB-010) |

With the optional Mosquitto kit in `broker/` there is no such restriction unless you add an ACL.

## Payload (version 1)

```json
{"v":1,"id":"nmb1x2k3a0","ts":1795500000000,"kind":"motion","level":"alert",
 "title":"거실 CSI: 움직임","body":"점수 1.16 · 임계값 0.5","ttl":8,"source":"broker"}
```

| Field | Meaning |
|---|---|
| `v` | Format version. A receiver ignores versions it does not know |
| `id` | Unique per alert within a run |
| `ts` | Time the app created the alert, milliseconds since the epoch |
| `kind` | `motion`, `enter`, `quiet`, `session`, `answer`, `lens` (a notice from a lens app, such as a timer ending) or `test` |
| `level` | `alert` (needs attention) or `info` |
| `title` | Up to 40 characters |
| `body` | Up to 90 characters |
| `ttl` | Seconds to keep the alert on screen |
| `source` | `broker`, `broker_with_simulator`, `replay`, `built_in_simulator`, or `local_model` for a model's answer |
| `re`, `model` | Only on answers: the id of the question and the model that answered |

Device identifiers are masked to four characters before an alert leaves the app (T-CON-011).
A receiver should show `source` whenever it is not `broker`, so simulated values are never
mistaken for a measurement (T-CON-012). A `local_model` answer is labelled as coming from the
PC's model, not as a sensor value.

## When an alert is sent

- A rule whose action is "알림 보내기" fires: motion starts on a link, a pinned device enters a room, or a link stays quiet for the set time. One rule fires at most once every 3 seconds.
- A validation session, when "검증 세션 안내도 보내기" is on: the start, each pass about 2 seconds after it ends (detected or missed, with the running count), and the result when the session is stopped (T-CON-013). This is what lets a person walk the link and read the outcome without returning to the PC.
- The "시험 알림 보내기" button.
- An answer to a spoken question, below.

## Questions from the phone or glasses (`lab/in/ask`)

A receiver can also ask. Wavrel Relay's "PC에 말로 묻기" button takes speech through the phone's
own voice input and publishes one question:

```json
{"v":1,"id":"qmb1x2k3","text":"거실에 누가 있어?","lang":"ko","from":"relay"}
```

| Field | Meaning |
|---|---|
| `v` | Format version, 1 |
| `id` | Chosen by the asker; the answer carries it back in `re` |
| `text` | The question, up to 300 characters |
| `lang` | `ko`, `en` or `zh`: the language the answer should be in |
| `from` | Who asked, for the log only (`relay` for the phone, `rokid_agent` for the relay server) |

In the desktop app's 모델 view, "휴대폰·안경 질문에 답하기" turns answering on and picks the model.
The question goes to that model on this PC (Ollama), with instructions to answer in at most 80
characters, and the answer goes out on `lab/out/notify` with `kind` `answer`, `source`
`local_model` and `ttl` 15. When answering is off, or a question arrives while two are still
being answered, the app says so in an alert instead of staying silent. Retained questions are
ignored. Any client that has the hub password can ask, so the app takes at most one new question
every 1.5 seconds (T-CON-020 and the app smoke test).

The same questions can come from away from home through the relay server: the Rokid app's custom
agent posts to the server, the server sends the question down the desktop app's own outgoing
connection, and the app hands it to the window as `lab/in/ask` with `from` `rokid_agent` and an id
starting with `r`. Only the alert the window publishes for that id goes back up the connection.
See [ROKID_AGENT.md](ROKID_AGENT.md).

## Lens cards (`lab/out/hud`)

The 안경 (Glasses) view in the desktop app runs one lens app at a time. The app keeps a card on the
glasses: a board of the rooms, a focus timer, a teleprompter, the last answer, captions, or what a
picture-reading model saw. Same rules as alerts: QoS 0, not retained, and on the embedded hub only
the app may publish it (all of `lab/out/` is the app's, T-HUB-010).

```json
{"v":1,"id":"hmb2c4d0","app":"room","card":"status","label":"방 상황","title":"집이 조용합니다",
 "rows":[["거실 링크","조용"],["고정한 기기","작업실"],["LED","꺼짐"]],"foot":"링크 1개 · 기기 3개",
 "ttl":0,"source":"built_in_simulator"}
```

| Field | Meaning |
|---|---|
| `v`, `id` | As for alerts |
| `app` | The lens app, `[a-z0-9-]`, up to 24 characters: `room`, `focus`, `prompter`, `answers`, `captions`, `look` |
| `label` | The app's name for the lens's top line, up to 12 characters, in the PC's language |
| `card` | `status`, `text`, `big`, or `clear` (take this app's card off the lens) |
| `title` | Up to 24 characters (not needed for `clear`) |
| `rows` | `status` only: up to 5 pairs of label (14) and value (22) |
| `body` | `text` only: up to 6 lines, 240 characters; line breaks are kept |
| `value`, `bar` | `big` only: a value of up to 10 characters, and a bar from 0 to 1 |
| `foot` | Up to 40 characters |
| `ttl` | Seconds on the lens; 0 keeps the card until the app replaces or clears it |
| `source` | As for alerts. A receiver labels anything but `broker` and `local_model` |

The app sends a card only when something on it changed, at most twice a second. A receiver shows
the newest card. An alert goes over it for its `ttl`, and then the card comes back. Wavrel Relay
draws every card in the same five lines (top line, title, main block, footer, with two rules),
because Rokid's CXR-L 1.1 fixes a screen's layout when the session opens: `status` rows become
"label · value" lines, a `big` value fills the main block at a large size with its bar at the start
of the footer, and a new card changes only the texts that differ (T-REL-007, T-REL-012, T-CON-028).
The desktop app's preview draws the same lines.

## Captions and pictures from the phone

Two lens apps take something from the phone. Like questions, any client with the hub password can
send these, so the app checks them and only uses them while that lens app is on.

`lab/in/caption`: a line the phone's speech recognition heard.

```json
{"v":1,"id":"cmb2c4d1","text":"오늘 회의는 세 시에 시작합니다","final":true,"lang":"ko","from":"relay"}
```

`text` is up to 200 characters. Partial lines (`final` false) replace each other on the lens; each
final line stays, and with translation on, the chosen model on the PC translates it.

`lab/in/look`: a question and one picture from the glasses camera.

```json
{"v":1,"id":"lmb2c4d2","text":"앞에 뭐가 있어?","lang":"ko","image":"/9j/4AAQSkZJRg…","from":"relay"}
```

`image` is a JPEG in base64, at most 60,000 characters, so the message stays under the hub's 64 KB
limit; Wavrel Relay shrinks the photo until it fits (the glasses send WebP; the relay re-encodes it as JPEG). The app passes it, through the main process,
only to the picture-reading model on the model server and takes one picture every 3 seconds at most
(T-REL-014, T-CON-028).

## Glasses status from the phone (`lab/in/glass`)

Wavrel Relay 0.10.1 and later tell the PC how the glasses are doing, so a lens app can be checked
from the PC without looking at the phone. The relay sends this when something changes and every 30
seconds while it is connected to the hub; the Glasses view shows "no word from the phone relay"
after 75 seconds without one.

```json
{"v":1,"state":"on","app":"hi-rokid","battery":82,"wearing":true,"shown":"hmb2c4d3","ok":true,"hud":true,"at":1764800000000,"from":"relay"}
```

| Field | Meaning |
| --- | --- |
| `state` | `on`, `off`, `connecting`, `paused` (Rokid's own assistant has the screen), `none` (not allowed yet), `need_approval`, `no_app`, `old_app` (the Rokid app is older than 1.11.0), `failed` or `unsupported` |
| `app` | `hi-rokid` or `rokid-ai`; left out when neither is installed |
| `battery`, `wearing` | from the glasses when they report it; left out otherwise |
| `shown`, `ok` | the `id` of the last card the relay tried to put on the lens, and whether it got there |
| `hud` | whether any lens card has come from the PC since the relay started |

It carries no name, serial or address of the glasses. Any client with the hub password could send
it, so the app only displays it: an unknown state is ignored and nothing else depends on it.

**Check connection** in the Glasses view puts a check card (`app` `check`, `ttl` 20) on the lens and
waits up to 8 seconds for a status whose `shown` is that card's id. It then says how long the card
took or, from the last `state`, what to do, and after 12 seconds puts the lens app's card back
(T-REL-016, T-CON-030 and the app smoke test).

## Trying it without glasses

- The 자동화 view shows the latest alert in a lens-shaped preview.
- "안경 화면 열기" opens a full-screen page on a black background with the current state, the score against the threshold, the session progress and the latest alert. On see-through displays black is transparent, so this page can be mirrored to display glasses as it is. `M` switches to a single color to preview monochrome displays, `Esc` closes it.
- Any MQTT client on the same network can watch the topic:

```sh
mosquitto_sub -h <address of this PC> -p 1883 -u lab -P <hub password> -t lab/out/notify
```

## Receivers

- [Wavrel Relay](../relay/README.md) for Android: shows each alert as a phone notification and,
  with lens cards, on Rokid glasses through Rokid's CXR-L SDK and the Hi Rokid app. Tests
  T-REL-001 to T-REL-004 check it against this format, including that a missing or unknown
  `source` is labelled rather than shown as a measurement. T-REL-010 and T-REL-011 cover the
  question it sends and the answer it receives, T-REL-012 and T-REL-007 the lens cards,
  T-REL-014 captions and pictures, and T-REL-016 the glasses status.

## Writing a receiver

1. Connect to the hub with the user `lab` and the hub password. The address and port are in the app's hub panel.
2. Subscribe to `lab/out/notify`.
3. For each message: parse the JSON, skip it if `v` is not 1, show `title` and `body` for `ttl` seconds, and mark it when `source` is not `broker`.

The hub accepts connections only from private network addresses, so the receiver has to be on the same network as the PC.
