# Japanese Core 500

Free, phone-first web app. No accounts, no server, no cost.

## What it does
- Profiles: each person adds their name and gets separate progress, saved in that phone's browser storage. Back up or move progress with Settings, Download my progress / Restore from file.
- The path: the core 500 list in frequency order (NINJAL CEJC conversation corpus), with phrases interleaved about 5 words to 2 phrases so phrases start on day one. Optional 156 reserve words after.
- The daily lesson, one button: due reviews, a few new words and phrases, quick recall, each new item in a sentence, quick recall again, one everyday conversation, then the new items from memory. You can pause and continue later the same day.
- Conversations: 24 everyday exchanges (shop, café, taxi, home, hotel, feeling sick). Hear it, then say your lines three times with less help each time: repeating, from a hint, from memory. Lines you miss come back until you say them. Each conversation returns after 2, 5, 14 and 30 days with less help, and ends with one thing to do for real.
- New items follow frequency order, except that up to half come from that day's conversation. All of them are in the core 500.
- New items slow down by themselves when reviews pile up, or after a lesson with low first-try accuracy (under 70% on new items or 90% on reviews halves them; both pauses them for a day). Home says why.
- After any miss: hear it, say it with the audio, say it alone. Then it comes back a few steps later.
- Three review cards per item, spaced repetition (SM-2 style): Listen (audio to meaning), Read (written form, kanji where normally used), Speak (meaning plus context to Japanese, checked by speech recognition).
- Kana course: hiragana and katakana in groups, multiple-choice drills inside the same daily reviews.
- No streaks, gems, or chests. Home shows reviews due, new items, and position on the path.

## Limits
- Speech check uses the browser's built-in recognizer (Chrome on Android, Safari on iPhone). Audio goes to Google or Apple. It checks the right words were recognized, not accent or pitch. Very short words (うん, ああ) recognize poorly.
- Audio is the phone's built-in Japanese voice. Quality depends on the phone.
- Example sentences, conversations and furigana are machine-generated and not native-checked.
- Progress lives on one phone per person unless backed up.

## Hosting
Must be served over HTTPS for the microphone. Any free static host works (GitHub Pages, Netlify, Cloudflare Pages). Open the URL on the phone, then Add to Home Screen.

## Changing the lessons
- `lesson-plan.js`: step order, repeat counts, caps, the days between repeats, the miss routine, and the accuracy marks.
- `tools/scenes-source.js`: the conversations. After editing, run `npm install kuromoji` once, then `node tools/build-scenes.js`.
- Word list: `node tools/build-data.js japanese-core-500.csv data.js`, then `node tools/build-scenes.js`.
- Bump VERSION in `sw.js` when any file changes.
