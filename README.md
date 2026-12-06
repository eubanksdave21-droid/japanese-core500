# Japanese Core 500 (first version)

Free, phone-first web app. No accounts, no server, no cost.

## What it does
- Profiles: each person adds their name and gets separate progress, saved in that phone's browser storage. Back up or move progress with Settings, Download my progress / Restore from file.
- The path: the core 500 list in frequency order (NINJAL CEJC conversation corpus), with phrases interleaved about 5 words to 2 phrases so phrases start on day one. Optional 156 reserve words after.
- Each new item: word with furigana, kana, romaji (until hiragana is learned), meaning, example sentence in context, audio, a speaking check, and a "Make it yours" note plus Japanese image search (Fluent Forever style).
- Three review cards per item, spaced repetition (SM-2 style): Listen (audio to meaning), Read (written form, kanji where normally used), Speak (meaning plus context to Japanese, checked by speech recognition).
- Kana course: hiragana and katakana in groups, multiple-choice drills inside the same daily reviews.
- No streaks, gems, or chests. Home shows reviews due, new items, and position on the path.

## Limits
- Speech check uses the browser's built-in recognizer (Chrome on Android, Safari on iPhone). Audio goes to Google or Apple. It checks the right words were recognized, not accent or pitch. Very short words (うん, ああ) recognize poorly.
- Audio is the phone's built-in Japanese voice. Quality depends on the phone.
- Example sentences and furigana are machine-generated and not native-checked.
- Progress lives on one phone per person unless backed up.

## Hosting
Must be served over HTTPS for the microphone. Any free static host works (GitHub Pages, Netlify, Cloudflare Pages). Open the URL on the phone, then Add to Home Screen.

## Rebuilding data.js from the spreadsheet
`npm install kuromoji` then `node tools/build-data.js japanese-core-500.csv data.js` (edit the two kuromoji paths at the top of the script).
