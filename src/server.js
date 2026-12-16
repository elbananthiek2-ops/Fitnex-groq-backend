import express from "express";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";

const app = express();
const PORT = Number(process.env.PORT || 3000);
const GROQ_API_KEY = process.env.GROQ_API_KEY;
const MODEL = process.env.GROQ_MODEL || "qwen/qwen3.8-27b";

// For a mobile app/WebView, set CORS_ORIGIN to the exact app origin if known.
// "*" is convenient for initial testing but should be narrowed when possible.
const allowedOrigins = (process.env.CORS_ORIGIN || "*")
  .split(",").map(x => x.trim()).filter(Boolean);

app.set("trust proxy", 1);
app.use(helmet({ crossOriginResourcePolicy: false }));
app.use(cors({
  origin(origin, callback) {
    if (!origin || allowedOrigins.includes("*") || allowedOrigins.includes(origin)) {
      return callback(null, true);
    }
    return callback(new Error("Origin not allowed by CORS"));
  },
  methods: ["GET", "POST", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization"]
}));
app.use(express.json({ limit: "5mb" }));

const scannerLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 10,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { error: "Too many scan requests. Please try again shortly." }
});

app.get("/", (_req, res) => {
  res.json({ service: "FITNEX Food Scanner API", status: "online" });
});

app.get("/health", (_req, res) => {
  res.json({
    ok: true,
    service: "FITNEX Food Scanner",
    groqConfigured: Boolean(GROQ_API_KEY)
  });
});

app.post("/api/analyze-food", scannerLimiter, async (req, res) => {
  if (!GROQ_API_KEY) {
    return res.status(503).json({ error: "Backend is missing GROQ_API_KEY." });
  }

  const { imageBase64, mimeType, correctionHint } = req.body || {};
  const allowedTypes = ["image/jpeg", "image/png", "image/webp"];

  if (typeof imageBase64 !== "string" || !allowedTypes.includes(mimeType)) {
    return res.status(400).json({
      error: "Send imageBase64 and mimeType (image/jpeg, image/png or image/webp)."
    });
  }

  const cleanBase64 = imageBase64.replace(/^data:image\/[^;]+;base64,/i, "");
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(cleanBase64) || cleanBase64.length > 5_000_000) {
    return res.status(400).json({ error: "Image data is invalid or exceeds the 3.5 MB limit." });
  }

  const imageUrl = `data:${mimeType};base64,${cleanBase64}`;
  const hint = typeof correctionHint === "string" ? correctionHint.slice(0, 300) : "";

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 55_000);

    let groqResponse;
    try {
      groqResponse = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        signal: controller.signal,
        headers: {
          "Authorization": `Bearer ${GROQ_API_KEY}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          model: MODEL,
          temperature: 0.2,
          max_completion_tokens: 1200,
          response_format: { type: "json_object" },
          messages: [
            {
              role: "system",
              content: `You identify foods from photos and provide approximate nutrition estimates.
Return ONLY valid JSON with this schema:
{
  "isFoodDetected": true,
  "mealTitle": "string",
  "confidenceNote": "string explaining uncertainty",
  "items": [{
    "name": "string",
    "servingDescription": "estimated portion; say uncertain if unclear",
    "caloriesKcal": 0,
    "proteinG": 0,
    "carbsG": 0,
    "fatsG": 0,
    "sugarsG": 0,
    "saltMg": 0,
    "fibreG": 0,
    "vitaminsSummary": "string or unknown",
    "mineralsSummary": "string or unknown"
  }]
}
If no food is visible, use isFoodDetected=false and items=[].
Do not claim exact measurements. Do not infer hidden ingredients with certainty.
Nutrition estimates from an image are approximate.`
            },
            {
              role: "user",
              content: [
                { type: "text", text: `Identify the visible food and estimate its nutrition. ${hint}` },
                { type: "image_url", image_url: { url: imageUrl } }
              ]
            }
          ]
        })
      });
    } finally {
      clearTimeout(timeout);
    }

    const raw = await groqResponse.text();
    if (!groqResponse.ok) {
      console.error("Groq API error:", groqResponse.status, raw.slice(0, 1000));
      return res.status(502).json({
        error: "Food analysis provider returned an error.",
        providerStatus: groqResponse.status
      });
    }

    let completion;
    try {
      completion = JSON.parse(raw);
    } catch {
      return res.status(502).json({ error: "Provider returned an unreadable response." });
    }

    const content = completion.choices?.[0]?.message?.content;
    if (typeof content !== "string") {
      return res.status(502).json({ error: "No analysis content was returned." });
    }

    let analysis;
    try {
      analysis = JSON.parse(content);
    } catch {
      return res.status(502).json({ error: "AI response was not valid nutrition JSON." });
    }

    if (typeof analysis.isFoodDetected !== "boolean" || !Array.isArray(analysis.items)) {
      return res.status(502).json({ error: "AI response did not match the expected schema." });
    }

    return res.json({
      ...analysis,
      disclaimer: "Nutrition values are visual AI estimates, not laboratory measurements or medical advice.",
      model: MODEL
    });
  } catch (error) {
    console.error("Food scan failed:", error?.name || "Error");
    if (error?.name === "AbortError") {
      return res.status(504).json({ error: "Food analysis timed out. Please try again." });
    }
    return res.status(500).json({ error: "Food analysis failed. Please try again." });
  }
});

app.use((err, _req, res, _next) => {
  console.error("Request error:", err?.message || "Unknown error");
  res.status(400).json({ error: "Invalid request or request origin." });
});

app.listen(PORT, "0.0.0.0", () => {
  console.log(`FITNEX backend listening on port ${PORT}`);
});
