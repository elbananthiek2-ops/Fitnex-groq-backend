# FITNEX Groq Food Scanner Backend

A small Node.js + Express API for the FITNEX food scanner. It sends food images to Groq's vision-capable Qwen model and returns approximate nutrition estimates.

## Endpoints

- `GET /` — service status
- `GET /health` — health check and whether a Groq key is configured (never returns the key)
- `POST /api/analyze-food` — analyze an image

## Request

Send JSON to `/api/analyze-food`:

```json
{
  "imageBase64": "BASE64_IMAGE_WITHOUT_OR_WITH_DATA_URL_PREFIX",
  "mimeType": "image/jpeg",
  "correctionHint": ""
}
```

Supported MIME types: `image/jpeg`, `image/png`, `image/webp`.

## Local run

Requires Node.js 20 or newer.

```bash
npm install
cp .env.example .env
```

Put the key in `.env` only for local testing, then:

```bash
npm start
```

Never commit `.env` or share the API key. `.env` is ignored by Git.

## Deploy on Render

Create a **Web Service** from the GitHub repository.

- Runtime: Node
- Build command: `npm install`
- Start command: `npm start`
- Health check path: `/health`

Add these environment variables in Render's private Environment section:

- `GROQ_API_KEY` = your private Groq key
- `GROQ_MODEL` = `qwen/qwen3.8-27b`
- `CORS_ORIGIN` = `*` for initial connection testing. Narrow this to the exact app origin when known.

Render supplies `PORT` automatically. Do not hardcode it.

After deployment, test `https://YOUR-SERVICE.onrender.com/health`.

## Frontend integration

Set the FITNEX backend URL to `https://YOUR-SERVICE.onrender.com` (no trailing slash), if the app's Configure Backend URL field expects a base URL.

Send `POST /api/analyze-food` with the JSON body shown above and `Content-Type: application/json`.

Important: verify the exact field names expected by the installed FITNEX APK. If the app uses different request/response field names, the frontend and backend contract must be adapted to match.

## Notes

- The model's food and nutrition estimates can be inaccurate, especially when portion size, oil, sauces, or hidden ingredients are not visible.
- The endpoint does not save uploaded images.
- Basic rate limiting is enabled. For a public release, add stronger abuse prevention and restrict CORS to the actual app origin where feasible.
