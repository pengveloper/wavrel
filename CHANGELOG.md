# Changelog

## Unreleased

- **Security.** A question asked away from home through the relay server never uses the home camera, even with "send a camera picture with glasses questions" on; only questions from the home network can. Every GitHub Action is pinned to a commit, the AWS deploy role can only start the small instances the relay server uses, the relay server keeps a short access log (credentials redacted by Caddy), and the site has a robots.txt.

## 0.11.0 (2026-12-07)

- **Connect the phone with one QR code.** The hub panel (and the Glasses view while no phone is connected) shows a QR code under Connect a phone. Scanned with the phone's camera, it opens Wavrel Relay, which asks once and then fills in the PC's address and password and starts; without the relay, it opens wavrel.com/pair, which installs it first. The values sit after `#`, so they never reach the website, and the PC hides the code after a minute. With several PC addresses, the relay picks the one on the phone's own network.
- Wavrel Relay no longer scrolls content under the status bar, and says how to pair when it has no PC yet.
- Shorter relay help and error texts that point at the QR code; the project guides and the website follow the same steps. The hub panel's close button moves to its title row, and the QR button says why it is off when the PC has no home-network address.
- **Wavrel Relay on Rokid CXR-L 1.1.2.** Rokid's current phone SDK, built against the API Rokid documents. It checks that the Rokid app (Rokid AI in mainland China, Hi Rokid elsewhere) is 1.11.0 or later and says so when it is older, asks only for the screen and camera scopes, counts the glasses as connected only once the session has started, and reconnects up to three times when the link drops. An approval saved by 0.10.0 or 0.10.1 may have to be given again. With Hi Rokid as the only Rokid app, the relay points the SDK at Hi Rokid before each connection (the SDK otherwise forgets it after a restart), and an SDK answer that the app is too old is a warning rather than a stop, since Hi Rokid numbers its versions differently.
- **One lens layout for every card.** CXR-L 1.1 fixes a screen's layout when the session opens, so every card now uses the same five lines and a new card changes only text: status rows read "label · value", and a timer's bar leads the footer. The phone's and the PC's previews and the website's drawing show the same lines. With nothing to show for a minute, the relay closes the session so the glasses go back to their own screen.
- Glasses photos arrive as WebP and are re-encoded as JPEG before they go to the PC.

## 0.10.1 (2026-12-04)

- **Glasses status on the PC.** Wavrel Relay tells the PC how the glasses are doing on `lab/in/glass`: connected or not, which Rokid app, battery, whether they are worn, and whether the last card reached the lens. The Glasses view shows it next to the preview and says when the phone has gone quiet.
- **Check connection.** One button in the Glasses view puts a check card on the lens and reports how long it took, or what to do from what the relay last said.
- **First-connection checklist in Wavrel Relay:** six steps from installing Hi Rokid to receiving a lens card, each ticked when it works, with the next thing to do.
- **Copy diagnostics in Wavrel Relay:** versions, the Rokid app and SDK, which SDK calls exist and the last 80 events, with MAC and IP addresses and tokens masked and no hub address, password or approval.
- Electron 45.5.0 and ws 8.23.1.

## 0.10.0 (2026-12-03)

- **Rokid Glasses 2 through CXR-L.** Wavrel Relay now reaches Rokid glasses through Rokid's public CXR-L SDK and the Rokid companion app (Hi Rokid, or Rokid AI in mainland China): the companion app asks once, and no developer licence file is needed. CXR-M, whose per-device licence Rokid issues only to business accounts, is gone; its saved licence, secret and Bluetooth details are removed on first start. The relay asks for no Bluetooth or location permission and needs Android 12 or later. Because CXR-L has no stable public reference, the relay calls it by name and says which call is missing if a release differs.
- **Lens cards (`lab/out/hud`).** Status rows, a few lines of text, or one large value with a bar, laid out for the 480 × 380 green waveguide display. Only changed texts are sent when a card keeps its shape; an alert goes over the card and then hands it back; Rokid's own assistant can take the screen and the card comes back after.
- **Glasses view with six lens apps:** room board, focus timer, teleprompter, the last answer from the PC's model, captions with translation by a local model, and look and ask (one picture from the glasses camera to a picture-reading model on this PC). A preview draws exactly what the lens shows.
- **Captions and the glasses camera in Wavrel Relay:** the phone's speech recognition sends each sentence on `lab/in/caption`; one shrunk glasses picture and a spoken question go on `lab/in/look`. The desktop app takes them only while the matching lens app is on, and the picture goes only to the model server through a new checked call (21 in all).
- **Three projects:** a home board on your glasses, live captions and translation, and ask what the glasses see. "Set up for this project" starts the lens app, and Undo puts back the one that was on.
- **Glossary:** waveguide display, head-up display, speech recognition (60 terms).

## 0.9.0 (2026-11-29)

- **Eval sets.** The Models view runs a fixed set of questions on every chosen model and grades each answer with simple rules written in the set: words that must or must not appear, a number, JSON with given keys, a length, a number of lines, the tool called. Each grade shows its reason, and a person can change it. The table shows the score, the median time to the first word and tokens per second, and the total time; the last eight runs are kept (scores only) and a run copies as a Markdown table.
- **Five built-in sets:** numbers and units, following a format, reading a sensor log, choosing a tool (the tools are never run during a test), and saying "I don't know". Sets are JSON in `bench/` with a passing sample answer for every text question; `npm test` grades the samples.
- **Glossary:** automatic grading (57 terms). The small-or-large-model project now runs two eval sets.

## 0.8.0 (2026-11-29)

- **Four AI projects.** Small model or large one, the same model at 4, 8 and 16 bits, asking your own documents, and setting the LED by asking. Each says why it matters, what it combines with and how far it can grow.
- **Ask your documents (RAG).** The Models view splits text (Wavrel's own projects and glossary, a .txt or .md file, or pasted text) into passages, indexes them with an embedding model, and answers from the three closest passages with their numbers. The window reaches the model server only through the main process, which checks the size of every request and reply.
- **Tool calling.** A model can ask to set the LED or read the room. The main process sends only these two fixed tool descriptions, the window checks the name, colour and seconds (1 to 60), and by default asks before the LED changes. A refused request is reported back to the model.
- **Blind comparison and time to first word.** Answers can be shown as A and B with names and speed hidden until you pick one; picks are counted per model. Each answer shows how long the first word took.
- **Glossary.** 56 terms, with chunking and cosine similarity added, and RAG, tool calling, quantization and benchmarks linking to the project that tries them.

## 0.7.0 (2026-11-29)

- **Learn view and wavrel.com/learn.** A model atlas of 18 open models from NVIDIA, Meta, xAI, Google, OpenAI, Alibaba and Mistral: size (total and active parameters), what each can do, license (free, with conditions, or limited commercial use), how to run it, what makes it different, and sources with the date they were checked. Enter your graphics memory, system memory and precision to see whether each model fits, runs split with system memory, or is too big; the estimate shows its formula.
- **Glossary.** 54 terms about models, running them, using them, boards and sensors, and the hub, each with a short and a longer explanation, an example, the term it is easily confused with, and a link to try it in Wavrel.
- **Projects go deeper.** Each project now says why it matters, what you can do with it, what to combine it with, and how far it can grow, and its concepts open the glossary.

## 0.6.2 (2026-11-27)

- **Getting started.** The first time the app opens (after the hub password is set), it offers three projects to start with, or a look around with simulated values. Picking one sets it up and opens its steps. The guide can be opened again from the Projects view.
- **Hardware check.** Each project now has a place to record what happened on real boards: a result for each success criterion, the last test session if there is one, and a short note with addresses masked. Records can only be made while real boards feed the hub, never from the simulator. A record where everything passed can be copied as a file for the repository's `evidence/` folder, and only such a file lets a project show as checked on hardware, with its date.
- The Projects view no longer raises an error on every redraw while it is open.

## 0.6.1 (2026-11-27)

- **Set up for a project.** Picking a project turns on, or adds, the automation rules it needs and the model switches it uses, and says how many. Undo puts back only what it changed; other rules and settings are untouched. It can also be done with a button, and the automatic setup can be turned off. wavrel.com/projects lists what each project sets up.

## 0.6.0 (2026-11-27)

- **Ask the camera.** The Models view takes one picture from the ESP32-CAM and asks a picture-reading open model (gemma3, llava, qwen2.5-vl and others) about it, showing the picture next to the answer. Questions from the glasses can carry a camera picture too. The picture goes only to the model server on this PC or the home network.
- **Projects.** A new Projects view and wavrel.com/projects/ list seven experiments that tie boards, models and glasses together: parts, firmware, steps and what success looks like, in Korean and English. Ticked steps and parts are saved on the PC; each step can open its screen. Projects are JSON files in `projects/`, checked in CI, so anyone can add one by pull request.
- "Broker" is now called the hub everywhere a person reads it, and the first-run screen explains what it is.

## 0.5.0 (2026-11-26)

### Desktop app
- **Models view.** Lists the models on a local Ollama server, sends one question to several of them in turn and shows each answer with its time, speed and load time. "Ask about the sensor log" builds the question from the recent log and says where the values came from.
- **Questions from the glasses.** A question spoken into Wavrel Relay comes to the PC on `lab/in/ask`; the model you pick answers in under 80 characters and the answer goes back to the phone and the lens as an alert. Chinese questions get Chinese answers.
- **Ask from anywhere.** A new panel connects the app to a relay server, so the Rokid app's custom agent can ask the PC at home while you are out. The PC opens no port; the token is sealed with the OS credential store.
- The broker dialog shows the app version and a link to new releases.

### Relay server (new, optional)
- `server/`: Rokid custom-agent endpoint and the desktop link, behind Caddy TLS on one small EC2 instance. Drops location and other metadata, stores nothing about questions, blocks repeated wrong keys. See [docs/ROKID_AGENT.md](docs/ROKID_AGENT.md).

### Wavrel Relay (Android)
- "Ask the PC out loud" sends what the phone's voice input heard as a question; answers show as "PC model".
- Release builds are signed with the project's own key, so later versions install over this one.

## 0.4.0 (2026-11-26)

- Renamed from Sentinel Lab to Wavrel: app, website (wavrel.com), repository and Android package (`com.wavrel.relay`). Settings from Sentinel Lab are picked up on first start.
- Website with Korean and English pages, the browser demo and the privacy policy.

Earlier versions were published under the name Sentinel Lab.
