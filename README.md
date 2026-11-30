# ShalaVaani

**Voice-first, two-way multilingual school communication PWA prototype between teachers and parents in India.**

ShalaVaani bridges communication between teachers and parents — transcribed, translated, summarized (for photos & PDFs), and spoken aloud in each person's preferred language (**Marathi**, **Hindi**, or **English**).

---

## Quickstart (One-Command Docker Setup, Zero `.env` Required)

No `.env` file and no external API keys are required to build, boot, and test ShalaVaani on port `3000`.

```bash
docker compose up --build
```

Open **http://localhost:3000** in your browser.

- **Without API keys**: OTP login (via the built-in Demo SMS Inbox toast), role & language onboarding, class creation (`Standard` + `Division`), natural class sorting, A4 Devanagari QR poster PDF download, parent enrollment/approval, plain-text fallback messaging, quick replies, child profile management, and notifications all work out of the box. Any AI voice/translation/TTS action displays a clear `"GEMINI_API_KEY not set"` prompt rather than crashing.
- **With Google AI Studio key**:
  ```bash
  cp .env.example .env
  # Set GEMINI_API_KEY in .env
  docker compose up -d
  ```

---

## Environment Variables (`.env.example`)

| Variable | Default in `docker-compose.yml` | Purpose |
| --- | --- | --- |
| `NEXT_PUBLIC_APP_URL` | `http://localhost:3000` | Base fallback URL when request host is unavailable |
| `DATABASE_URL` | `postgres://shalavaani:shalavaani@db:5432/shalavaani` | PostgreSQL 16 connection string |
| `JWT_SECRET` | `shalavaani-local-dev-secret-change-in-prod` | HMAC-SHA256 signing secret for HttpOnly session cookies & OTP HMAC |
| `GEMINI_API_KEY` | *(empty)* | Google AI Studio key for multimodal STT, translation, vision/PDF reading, and TTS |
| `GEMINI_TEXT_MODEL` | `gemini-3.5-flash-lite` | Multimodal Gemini model |
| `GEMINI_TTS_MODEL` | `gemini-2.5-flash-preview-tts` | Gemini speech synthesis model (`Kore` voice, `mr-IN`/`hi-IN`/`en-IN`) |
| `TTS_PROVIDER` | `gemini` | TTS backend (`gemini` or `sarvam`) |
| `SARVAM_API_KEY` | *(empty)* | Optional Sarvam AI Bulbul TTS key when `TTS_PROVIDER=sarvam` |
| `OTP_DELIVERY_MODE` | `demo_inbox` | `demo_inbox` (shows OTP toast locally), `msg91`, or `twilio` |
| `SMS_API_KEY` | *(empty)* | Live SMS gateway key when using `msg91` or `twilio` |

---

## Architecture & Key Capabilities

- **Next.js 14 App Router (`output: "standalone"`)** + **TypeScript (`strict: true`)** + **Tailwind CSS** + **Lucide Icons** on `node:20-alpine` (pure-JS/WASM dependencies only).
- **PostgreSQL 16 (`postgres:16-alpine`)** initialized idempotently with advisory locking via `db/init.sql` and `lib/db.ts`.
- **Stateless Auth & Mandatory Salutations (`lib/auth.ts`, `lib/salutation.ts`)**: HttpOnly `HS256` JWT sessions (`jose`), atomic HMAC-SHA256 OTP verification, role-locked onboarding, and localized salutations (`Mr.`/`Mrs.`/`Ms.`/`Dr.`).
- **Private Local Volume Storage (`lib/storage.ts`)**: Audio recordings, TTS WAVs, and image/PDF attachments stored at `/app/data/uploads` and served through authenticated `GET /api/files/[...path]` with ownership checks, magic-byte validation, and HTTP `Accept-Ranges`.
- **Multimodal AI & Lazy Cached TTS (`lib/gemini.ts`, `lib/providers/tts.ts`, `lib/audio/pcmToWav.ts`)**: Single-call voice transcription, trilingual Marathi/Hindi/English translation, up to 3 concise key points, photo/PDF summarization, and on-demand WAV caching per recipient language.
- **HarfBuzz-Shaped Devanagari A4 QR Poster PDF (`GET /api/classes/[id]/poster`)**: Pure-JS/WASM PDF generation using `harfbuzzjs`, `NotoSansDevanagari-Regular.ttf`, `pdf-lib`, and `qrcode`.
- **Resilient Offline & Thread UX (`lib/offlineQueue.ts`, `public/sw.js`)**: IndexedDB queued messages with sync mutex, newest-first notice/private feeds with search, sort toggle, `"Show older"`, collapsible long messages, and direct quoted replies (`reply_to_message_id`) from a fixed top Parent voice composer.
