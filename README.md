# Kira Buah 🍎

Turns messy WhatsApp fruit orders (English / Malay / Chinese / mixed) into a clean order list.
Built for one real seller: a fruit wholesaler in Malaysia.

**Who it's for:** my dad, who sells fruit and gets orders by WhatsApp text, lists and voice notes.

## What it does

### 💬 Chats tab (main screen)
- WhatsApp-style chat list — **add a customer by name**, each customer gets their own chat with avatar, last-message preview and a "?" badge when the AI is waiting for an answer.
- Chat like the customer would: the AI reads the message, extracts the order, and asks questions **only for what is genuinely missing** — all missing questions together in one message, never one-per-turn, never re-asking something already answered.
- **Voice notes**: 🎙 record straight into the chat composer; the recording is transcribed to text (Whisper-compatible speech-to-text, works with Malay / English / 中文) and sent like a normal message.
- When everything is clear, tap **✓ Save order** — the order goes to the Orders tab and the customer's habits are remembered.
- The AI does the *reading* only: dates, ringgit-to-kg maths and totals are computed in code, never by the AI. Nothing is saved until the seller confirms.

### 🧠 How the AI "remembers"
- **Conversation memory**: the last ~12 turns are sent with every message, so short follow-ups ("green", "ringgit", "esok") resolve in context — the full order is carried forward and answered questions are never re-asked.
- **Order state tracker** (code, not AI — `order-state.js`, shared by app and tests): a structured state per chat (`customer_name`, `phone`, `fruits[]` with name/qty/unit/amount, `delivery_locations`, `fulfilment`, `pickup_day/time`). After every AI round the new info is merged **in code**: corrections overwrite ("change the red apples to 3kg"), additions append, nothing resets until the order is saved.
- **Missing-information tracker** (`missingInfo`): checks what is still genuinely needed (qty? unit? fulfilment? day/time?) and the chat asks all of it in one natural message.
- **Customer habit memory**: every saved order records which unit each customer used per fruit. Next time "2 apple" from a customer who always buys cartons is understood as cartons — still flagged for confirmation, never silently guessed. Stored with the app data in Supabase and cached in the browser.
- **Varieties are separate products**: "red apple" and "green apple" are two items; a generic "apple RM10" with several varieties on the price list triggers "Which apple?" — the answer renames the item, no duplicates.
- **Money vs quantity orders**: "apple RM10" is a complete order (no unit questions, amount is enough); "2kg apple" needs a unit if unclear. Displayed accordingly: RM items show the amount, quantity items show qty + unit.

### 📋 Orders tab
- Orders grouped by day (Today / Tomorrow), each card shows customer, time, fulfilment badge (self pickup / Lalamove), a clean item list (name · qty+unit · line total) and the grand total.
- Paid ✓ toggle, New → Packed → Done status, **Copy for Lalamove** button with everything the driver needs.

### 🧮 Summary tab
- "How much of each fruit to prepare for the day" — all orders for the selected date combined, shown as a **bar chart**: the longest bar is the fruit you need most of. Expected sales total at the bottom.

### 🏷️ Prices tab
- One name per fruit (any language — the AI matches "青苹果", "epal hijau", "green apple" automatically; no alias lists to fill).
- Each fruit shows as a compact row (name + prices); tap **Edit** to open the full form (prices per kg/pcs/carton/small box, default unit, available), **Save** to apply.
- "+ Add fruit" at the top. Prices are SAMPLES until you tap "My prices are correct".
- Price questions ("berapa apple hijau?") get a ready-to-copy reply — language auto-detected from the message (中文字 → 中文, harga/berapa → BM, else English).

### Design
Apple iOS design language: SF Pro system font, #007AFF accent, frosted-glass top bar and tab bar, large title, pill buttons, press states, light + dark mode (`prefers-color-scheme`). Mobile-first with a bottom tab bar; ≥768px switches to a left sidebar. WCAG-AA contrast, aria-labels, visible focus states.

## Not built (honest list)
- No WhatsApp/Telegram integration — the seller types what the customer said (or records a voice note).
- App data is stored as one shared JSON document in Supabase. Browser `localStorage` remains a local cache; seller settings and the access code stay on each device. Use one editing device at a time; conflict resolution for simultaneous or stale-device edits is not implemented.
- This is a single-seller shared workspace, not a multi-account database. Anyone with the shared access code can access the app data.
- Speech-to-text needs a Whisper-compatible API key (see Deploy).

## Run locally
```
node scripts/dev.js               # start at http://localhost:3000 (reads .env, no login needed)
```
Create a Supabase project, run [`supabase/schema.sql`](./supabase/schema.sql) in its SQL Editor, then add these values to `.env` (git-ignored):
```
SUPABASE_URL=https://YOUR_PROJECT.supabase.co
SUPABASE_SERVICE_ROLE_KEY=...     # server-side only; never use the anon key here
ACCESS_CODE=...                   # shared code required by the data API
```
On first successful connection, if the Supabase table is empty, the app imports the current browser's saved orders, chats, prices and habits. Connect from the browser that has the existing data first; later connections load the database state. Keep the original browser data until the header confirms the cloud database is connected. Every user enters the same access code on the welcome screen or Seller login. It is shared access, not individual user authentication.

AI and speech-to-text keys also go in `.env`:
```
ANTHROPIC_BASE_URL=...            # e.g. https://api.ilmu.ai/anthropic
ANTHROPIC_API_KEY=...
ANTHROPIC_MODEL=...
WHISPER_API_URL=https://api.groq.com/openai/v1/audio/transcriptions   # free tier works
WHISPER_API_KEY=...
WHISPER_MODEL=whisper-large-v3
```

## Deploy (Vercel, about 10 minutes)
1. Push this folder to a GitHub repo, then import it at vercel.com (framework: **Other**, no build command).
2. Create a Supabase project and run [`supabase/schema.sql`](./supabase/schema.sql) in its SQL Editor.
3. In Project > Settings > Environment Variables add:
   - `SUPABASE_URL` = your Supabase project URL
   - `SUPABASE_SERVICE_ROLE_KEY` = the project service-role key (**server-side only; never add it to frontend code**)
   - `ACCESS_CODE` = a shared access code for the app
   - AI, pick ONE:
     - ILMUcode / any OpenAI-compatible API: `AI_API_URL`, `AI_API_KEY`, `AI_MODEL`
     - or Anthropic: `ANTHROPIC_API_KEY` (optional `ANTHROPIC_MODEL`)
   - Voice transcription, optional: `WHISPER_API_URL` (e.g. Groq free tier `https://api.groq.com/openai/v1/audio/transcriptions`), optional `WHISPER_API_KEY` (defaults to `AI_API_KEY`) and `WHISPER_MODEL` (default `whisper-1`)
4. Redeploy. Open the app and enter the shared access code at Seller login (or in Settings). On the first connection, the app imports local data only if the database is empty. Set real prices in the **Prices** tab and tap "My prices are correct".
5. On the phone: browser menu > Add to Home screen.

## Develop
```
node test/run.js                  # 49 tests: dates, RM-to-kg, totals, API, speech-to-text, order state, question filter
node scripts/build-prompt.js      # after editing prompt/system_prompt.txt
node scripts/dev.js               # local server at http://localhost:3000
npx vercel dev                    # alternative: real Vercel CLI (requires login)
```

## Files
- `public/index.html` the UI (iOS-style, EN / BM / 中文, light + dark)
- `public/lib.js` dates, price maths, totals, replies (tested)
- `public/order-state.js` the order-state merge + missing-info tracker (shared with tests)
- `api/data.js` guarded Supabase read, first-time import and state update endpoint
- `supabase/schema.sql` the Supabase state table
- `api/parse.js` the AI call (conversation history + order state), `prompt/system_prompt.txt` the extraction prompt
- `api/transcribe.js` mic recording → speech-to-text (Whisper-compatible)
- `scripts/dev.js` local dev server; `scripts/build-prompt.js` prompt compiler
- `test/run.js` + `test/helpers/order-state.js` the test suite
- Never commit real customer chats. Keep them in a git-ignored `private/` folder.
