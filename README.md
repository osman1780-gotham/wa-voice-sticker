# Voice sticker bot (WhatsApp)


Send a video to your own "message yourself" chat. It comes back as an animated
WhatsApp sticker (512x512, up to 8s, <=500KB) with the original sound attached.


## How it works
- `@whiskeysockets/baileys` holds the WhatsApp linked-device connection (unofficial client).
- `ffmpeg` center-crops the video to square, scales to 512x512, encodes animated WebP,
  and extracts the audio as Ogg Opus. Audio rides on the sticker's `audioMessage` field.
- It only ever writes inside the account's own self-chat. No other contact, no groups,
  no outgoing-first messages.


## Env
- `BOT_NUMBER`      number to pair, digits only with country code
- `CONTROL_TOKEN`   secret for /status and /pair
- `SESSION_KEY`     key used to encrypt the session backup
- `SESSION_BACKUP_URL`  HTTP endpoint that accepts PUT (GET returns the blob)
- `MAX_SECONDS`     hard sticker length cap (default 15; visitors pick 8 or 15)
- `RENDER_EXTERNAL_URL` set automatically on Render, used for the keep-alive ping


## Endpoints
- `GET /health`           always 200, used by the keep-alive ping
- `GET /status?t=TOKEN`   connection state, whether paired
- `GET /pair?t=TOKEN`     requests an 8-digit pairing code (expires quickly)


## Pairing
WhatsApp > Settings > Linked devices > Link a device > "Link with phone number instead"
> type the 8-digit code.

