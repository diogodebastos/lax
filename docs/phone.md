# Lax on the phone

Pairing, the layouts for each screen, hearing you, and the Life menu. Back to the [README](../README.md).

## In a browser on the Mac

When the phone isn't next to you, `lax open` (or `npm run open` in the repo) opens the same page in your browser, already paired. It is the "open Lax" link on `http://localhost:7777/pair`; the link carries Lax's token, so the command hands it to the browser and never prints it.

- **Questions and approvals** show there as on the phone, with the same buttons: answer in either place and the other clears. The tab's title counts what's waiting, `(1) Lax`. An open tab counts as you being reachable, so a scheduled job that asks will wait for it; close the tab when you leave the Mac without the phone.
- **Typing**: a line under the terminal. Start typing, Enter sends, to Lax or to the session whose tab is open. On a question, **✎ other** takes the answer you type (Esc cancels).
- **Voice**: hold space, or click Lax (Chrome or Safari; Firefox and Brave have no speech recognition, so they type). It is the browser's own recognition, not Whisper on the Mac, which only the app records for.
- **Sound**: click "wake" once after opening, or the browser keeps Lax silent. It speaks with one of the Mac's voices.
- The app's extras aren't there: the link that stays up with the screen off, approvals that wake the phone, vibration.

## Phone

1. Open `http://localhost:7777/pair` on the Mac and scan the QR code with the phone. Open it in **Chrome**; Brave has no speech recognition.
2. Tap "wake", then tap Lax to talk. (Through your own domain, Access asks for your email and a PIN the first time.)
3. The Android app adds a background link, approvals that wake the phone, and the Flip's cover screen: [android/README.md](../android/README.md).

### Typing, when you can't talk

With the phone open there is a line under the terminal, the same one as in a browser on the Mac. Tap it: the keyboard comes up, the terminal makes room and Lax's half stays where it is. The keyboard's **send** (or **▶**) sends what you typed, to Lax or to the session whose tab is open (you can change tab while you type), and the keyboard goes away. On a question, **✎ other** takes the answer you type; closing the keyboard gives the question its buttons back.

- Typing never opens the mic: while the keyboard is up, a tap on Lax only closes it.
- The phone's keyboard helps as usual (suggestions, swipe, a capital to start); what you type is sent as typed, nothing is "corrected" by Lax.
- Not on the cover screen: a keyboard would leave no room for anything else there. Folded, it is voice and the buttons.
- In the app the keyboard's height comes from Android (app 0.3.2); in a phone's browser, from the browser.

### Hearing: Whisper on the Mac

The app records you itself and feeds the same audio to Android's recognizer (Android 13+), so your words still show live and it still decides when you're done. Then the recording goes to the Mac (`/api/hear`) and Whisper (whisper.cpp, the `small` model) writes it down, with your names as its prompt; the vocabulary's fixes apply on top. It's better on names and Portuguese: "come eat and push" becomes "commit and push".

- When Whisper's words differ, they show for 1.5 s; tap or swipe to keep the phone's. Quick actions skip it.
- The phone's words go as they are if Whisper isn't up, fails or takes over 10 s.
- Free, and nothing leaves the Mac. `npm run whisper` builds it into `~/.lax-tools` (no Homebrew), then restart Lax. It runs next to Lax on port 7778, kept loaded (~600 MB, 1.5-2.5 s for a short message on an Intel Mac). `LAX_WHISPER_BIN` / `LAX_WHISPER_MODEL` point elsewhere.

### Speaking: an ElevenLabs voice (optional)

Lax speaks with the device's own text-to-speech. With an [ElevenLabs](https://elevenlabs.io) key on the Mac it can speak with an ElevenLabs voice instead: the page asks the Mac for each sentence as audio and plays it (`lib/eleven.mjs`, `POST /api/speak`).

- Put the key in `~/.lax/secrets/env.json` as `ELEVENLABS_API_KEY` and restart Lax. The key stays on the Mac; the phone never sees it. `ELEVENLABS_VOICE_ID` picks the voice and `ELEVENLABS_MODEL` the model (default `eleven_flash_v2_5`, the low-latency one, which follows Lax's language setting).
- Then switch on **ElevenLabs voice** in the Life menu, under voice. The switch only shows when the Mac has a key.
- The device's voice still speaks whenever no audio comes back: no key, no network, ElevenLabs says no, or it takes over 6 s. Lax is never left mute.
- Only the start of a long answer is spoken (600 characters, cut at a sentence end), and short lines Lax repeats are kept as audio so they are not paid for twice.
- Not through the sealed relay yet: there, the device's voice is used, so what Lax says does not cross the relay in the clear.
- What Lax says is sent to ElevenLabs as text. Leave the switch off for anything you would not send to a third party.

## Bodies

One URL. The layout follows the screen, and `?layout=wide|tall|big` forces one:
- **wide** (closed phone, 512×260 cover strip): Lax on the left, bubble and terminal on the right
- **tall** (cover screen held sideways, 260×512): Lax on top, terminal below
- **big** (open / Flex mode): Lax above the fold; session chips, terminal and buttons below it

## Life menu

Tap **LAX ≡** to open the menu. It reads top to bottom:
- **Settings**: name, species (what it hatched as; "pick it myself" while the bars get tuned), theme (system / light / dark), voice and pitch, whether it reads every "done", where talk goes, phone approvals and the wait time
- **♥ Lax's life** (read-only): stats (level, stage, XP, streak, mood, traits…), tools (this week, each trait's tools added up as the traits count them, Bash a tenth, against what it needs; the worn one marked), milestones
- **What Lax knows**: how many notes and episodes, its skills (install or decline a draft after reading it; forget an installed one), its newest episodes (forget one: tap twice). Milestones and episodes show the newest 5; "show all" opens the rest
- **Rebirth**: hold for 2s to start a new life. Its life (`life.db`) is wiped; your settings stay. What it knows stays too, unless you switch on "forget what it knows too" (notes, episodes and skills go; how it learns stays)
