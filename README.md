# ShalaVaani

**Voice-first, two-way multilingual school communication PWA prototype between teachers and parents in India.**

ShalaVaani does one thing reliably: moves messages between a teacher and a parent — transcribed, normalized, summarized (for photos & PDFs), translated, and spoken aloud in each person's preferred language (**Marathi**, **Hindi**, or **English**).

---

## Quickstart (Zero-Env 1-Command Docker Boot)

No `.env` file and no secret API keys are required to build, start, and use OTP onboarding, class creation, A4 QR posters, and parent approvals.

```bash
docker compose up --build
```

Open **http://localhost:3000** in your browser.

### Enabling Live Voice, Translation & TTS (Free Google AI Studio Key)

1. Copy the example environment file:
   ```bash
   cp .env.example .env
   ```
2. Add your free Google AI Studio `GEMINI_API_KEY` inside `.env`.
3. Restart the app container:
   ```bash
   docker compose up -d
   ```

---

## Environment Variables (`.env.example`)

| Variable | Default | Purpose |
| --- | --- | --- |
| `NEXT_PUBLIC_APP_URL` | `http://localhost:3000` | Base URL embedded in A4 QR posters and invite links |
| `DATABASE_URL` | `postgres://shalavaani:shalavaani@db:5432/shalavaani` | PostgreSQL 16 connection string |
| `JWT_SECRET` | `shalavaani-local-dev-secret-change-in-prod` | HMAC-SHA256 signing secret for HttpOnly session cookies (`jose`) |
| `GEMINI_API_KEY` | *(empty)* | Google AI Studio key for multimodal STT, translation, vision/PDF reading, and TTS |
| `GEMINI_TEXT_MODEL` | `gemini-3.5-flash-lite` | Multimodal Gemini model (supports `gemini-3.8-flash`) |
| `GEMINI_TTS_MODEL` | `gemini-2.5-flash-preview-tts` | Gemini speech synthesis model (`Kore` voice, `mr-IN`/`hi-IN`/`en-IN`) |
| `TTS_PROVIDER` | `gemini` | TTS backend (`gemini` or `sarvam`) |
| `SARVAM_API_KEY` | *(empty)* | Optional Sarvam AI Bulbul TTS key when `TTS_PROVIDER=sarvam` |
| `OTP_DELIVERY_MODE` | `demo_inbox` | `demo_inbox` (shows OTP toast locally), `msg91`, or `twilio` |
| `SMS_API_KEY` | *(empty)* | Live SMS gateway key when using `msg91` or `twilio` |

---

## Architecture Overview

- **Next.js 14 App Router (`output: "standalone"`)** + **TypeScript (`strict: true`)** + **Tailwind CSS** + **Lucide Icons**, running on `node:20-alpine` (pure-JS dependencies only, zero native/OpenSSL binaries).
- **PostgreSQL 16 (`postgres:16-alpine`)** initialized idempotently via `db/init.sql` and verified on startup by `lib/db.ts`.
- **Private Local Volume Storage (`lib/storage.ts`)** at `/app/data/uploads` (`audio-files/` & `attachments/`), streamed strictly through authenticated `GET /api/files/[...path]` with path-traversal protection and HTTP `Accept-Ranges` byte-range support.
- **Stateless Auth (`lib/auth.ts`)** using HttpOnly `HS256` JWT cookies via `jose` and salted SHA-256 OTP hashes in `otp_codes`.
- **Single-Call Multimodal AI (`POST /api/messages/prepare`, `lib/gemini.ts`)** collapsing STT, code-mix normalization, handwritten photo/PDF reading, summarization, numeric confirmation, and trilingual translation into one Zod-validated `@google/genai` call.
- **Lazy On-Demand TTS with Permanent Disk Cache (`GET /api/messages/[id]/audio`, `lib/providers/tts.ts`, `lib/audio/pcmToWav.ts`)** wrapping 24 kHz 16-bit mono PCM into standard WAV headers and caching per language on disk.
- **Pure-JS A4 QR Poster PDF (`GET /api/classes/[id]/poster`)** built with `pdf-lib`, `@pdf-lib/fontkit`, `NotoSansDevanagari-Regular.ttf`, and `qrcode`.

---

## 6-Scenario Demo Guide

0. **Zero-Key Boot Test**: Run `docker compose up --build` with no `.env`. Open `http://localhost:3000`, verify `+91` OTP via the Demo SMS Inbox toast, create a Teacher class, download the A4 QR Poster PDF, and verify AI buttons gracefully show `"GEMINI_API_KEY not set"`.
1. **Marathi Voice Notice + Numeric Confirmation**: With `GEMINI_API_KEY` set, Teacher records *"शुक्रवारपर्यंत सर्वांनी 500 रुपये भरायचे आहेत"*, reviews preview + `"पाचशे, 500 रुपये"` confirmation, and sends. Parent hears Marathi TTS and sees actionable key points.
2. **Handwritten Timetable Photo**: Teacher attaches a photo of a handwritten exam timetable; Gemini extracts rows chronologically so the parent hears exam dates in order and can open the full original photo.
3. **Multi-Page English PDF Circular**: Teacher attaches a 5-page English PDF circular; parent hears a 2–4 sentence Marathi summary and can inspect the full original PDF labeled *"AI सारांश — खात्री नसल्यास मूळ कागद पहा"*.
4. **Cross-Language Parent Voice Reply**: Parent opens *Talk to Teacher*, holds/taps the `76px` mic button to speak in Hindi, confirms via verbal read-back (*"तुम्ही म्हणालात... पाठवू का?"*), and Teacher sees Marathi translation + expandable original Hindi transcript + original audio player.
5. **Noise Escalation & 6s Silence Auto-Stop**: Recording 6 seconds of silence auto-stops and prompts *"पुन्हा प्रयत्न करा"*; 3 noisy/unclear recordings escalate through retry speech, quiet-place hint, and keyboard + quick-reply fallback.
6. **End-to-End QR Enrollment & Heard Tracking**: New parent completes OTP, scans QR or opens `/join/[code]`, enters child name & roll number, gets 1-tap Teacher approval, plays the Class Notice past 80% (`sent` -> `delivered` -> `heard`), and Teacher sees *"Heard by X of Y"* + unheard list + *Remind* action.
