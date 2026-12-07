# Kira Buah 🍎

Turns messy WhatsApp fruit orders (English / Malay / Chinese / mixed) into a clean order list.
Built for one real seller: a fruit wholesaler in Malaysia.

**Who it's for:** my dad, who sells fruit and gets orders by WhatsApp text, lists and voice notes.

## What it does
- **Chats tab**: add customers and chat WhatsApp-style — type what the customer would say, the AI reads it, asks "carton or pcs?" when unclear, and you answer right in the chat. Orders saved from a chat remember that customer's units (carton vs kg etc.) for next time.
- Voice notes: 🎙 record straight into the chat, transcribed to text (Whisper-compatible).
- Code, not the AI, does the maths: `RM50 orange` becomes kg using today's price list, weekday names (Jumaat, 星期五) become real dates, totals and delivery fee are added up.
- Review card: nothing is saved until the seller confirms. Unclear things (e.g. "kotak" = carton or small box?) are flagged, never guessed.
- Order list grouped by day, paid / packed / done, **Copy for Lalamove** button.
- Summary: how much of each fruit to prepare for a day.
- Price questions ("harga apple hijau berapa?") get a ready reply in BM / English / 中文 to copy back into WhatsApp.

## Not built (honest list)
- No WhatsApp integration. The seller copies a message and pastes it in.
- Voice input: tap **Record voice** on the New tab to record speech; the recording is transcribed (Whisper-compatible speech-to-text, works with Malay / English / 中文) into the message box, then review it before reading the order. Works in any browser with a microphone.
- Orders are stored in the phone's browser (localStorage), so they live on one device only.

## Deploy (Vercel, about 10 minutes)
1. Push this folder to a GitHub repo, then import it at vercel.com (framework: **Other**, no build command).
2. In Project > Settings > Environment Variables add:
   - `ACCESS_CODE` = any short code (stops strangers using your AI credit)
   - AI, pick ONE:
     - ILMUcode / any OpenAI-compatible API: `AI_API_URL`, `AI_API_KEY`, `AI_MODEL`
     - or Anthropic: `ANTHROPIC_API_KEY` (optional `ANTHROPIC_MODEL`)
   - Voice transcription, optional: `WHISPER_API_URL` (e.g. `https://api.openai.com/v1/audio/transcriptions`), optional `WHISPER_API_KEY` (defaults to `AI_API_KEY`) and `WHISPER_MODEL` (default `whisper-1`)
3. Redeploy. Open the link on the phone, go to the **Prices** tab, enter the access code, set real prices, tap "My prices are correct".
4. On the phone: browser menu > Add to Home screen.

## Develop
```
node test/run.js                  # 42 tests: dates, RM-to-kg, totals, API, speech-to-text, habits
node scripts/build-prompt.js      # after editing prompt/system_prompt.txt
node dev-server.js                # local server at http://localhost:3000 (reads .env, no Vercel login needed)
npx vercel dev                    # alternative: run with the real Vercel CLI (requires login)
```

## Customer habit memory
Every saved order records which unit each customer used per fruit (carton / pcs / kg).
Next time that customer sends an ambiguous message like "2 apple", the AI is told
"green apple: usually carton" and assumes that unit — still flagged for confirmation,
never silently guessed. Stored in the browser's localStorage (`kb_habits`).
Chat history per customer is stored too (`kb_chats`), WhatsApp-style.

## Conversation memory
The chat sends the last ~12 turns of the customer's conversation to the AI, so follow-up
answers ("green", "ringgit", "esok") resolve in context: the full order is carried forward,
answered questions are never re-asked, and each answer is applied to the item it clarifies.

## Price replies
When the customer asks a price ("berapa harga apple hijau?"), the app builds a ready-to-copy
reply. The language is auto-detected from the customer's message (Chinese characters → 中文,
Malay keywords like harga/berapa → BM, otherwise English) — no manual language picker.

## Order state tracker (code, not AI)
Each chat keeps a structured order state (`order-state.js`, shared by app + tests):
`customer_name`, `phone`, `fruits[]` (name, quantity, unit / amount), `delivery_locations`,
`fulfilment`, `pickup_day/time`. After every AI round the new info is MERGED in code —
corrections overwrite ("change to 3kg"), additions append, existing items are never reset.
A missing-information tracker (`missingInfo`) checks what is still genuinely needed and the
chat asks ALL missing items together in one message instead of one question per turn.

## Files
- `public/index.html` the phone UI (EN / BM / 中文)
- `public/lib.js` dates, price maths, totals, replies (tested)
- `api/parse.js` the AI call, `prompt/system_prompt.txt` the extraction prompt
- `api/transcribe.js` mic recording -> speech-to-text (Whisper-compatible)
- Never commit real customer chats. Keep them in a git-ignored `private/` folder.
