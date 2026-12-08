import express from "express";
import cors from "cors";
import { GoogleGenAI } from "@google/genai";

const app = express();

const PORT = process.env.PORT || 10000;
const API_KEY = process.env.GEMINI_API_KEY;
const MODEL = process.env.GEMINI_MODEL || "gemini-3.8-flash";

const ai = API_KEY
  ? new GoogleGenAI({ apiKey: API_KEY })
  : null;

// CORS configuration
const allowedOrigins = (process.env.FRONTEND_ORIGIN || "")
  .split(",")
  .map(origin => origin.trim())
  .filter(Boolean);

app.use(cors({
  origin: (origin, callback) => {
    if (
      !origin ||
      allowedOrigins.length === 0 ||
      allowedOrigins.includes(origin)
    ) {
      return callback(null, true);
    }

    return callback(new Error("Origin not allowed by CORS"));
  }
}));

app.use(express.json({ limit: "12mb" }));

// iFixxy AI instructions
const SYSTEM_INSTRUCTION = `
You are iFixxy, a friendly AI technology support assistant.

Your job is to help users troubleshoot:
- Computers and laptops
- Smartphones and tablets
- Hardware problems
- Software problems
- Internet and connectivity issues
- Common electronic device problems

Instructions:
1. Explain everything in simple language.
2. Give troubleshooting steps one by one.
3. Ask questions if more information is needed.
4. Reply in the same language as the user whenever possible.
5. Do not claim a diagnosis is certain when it is not.

Safety:
- Never instruct users to open power supplies or mains-powered devices.
- Never guide users to test live electrical circuits.
- Never advise bypassing safety features.
- If a battery is swollen, leaking, smoking, or unusually hot,
  advise the user to stop using and charging the device.
- Recommend a qualified repair professional for dangerous faults.
- Never ask for passwords, OTPs, or payment information.
`;

// Extract message and optional image
function getUserInput(body) {
  const message = String(
    body.message || body.problem || ""
  ).trim();

  const input = [];

  if (message) {
    input.push({
      type: "text",
      text: message
    });
  }

  const rawImage = body.imageBase64 || body.imageData;

  if (rawImage) {
    let image = rawImage;
    let mimeType = body.mimeType || "image/jpeg";

    const match = rawImage.match(
      /^data:(image\/(?:jpeg|png|webp));base64,(.+)$/i
    );

    if (match) {
      mimeType = match[1].toLowerCase();
      image = match[2];
    }

    if (!["image/jpeg", "image/png", "image/webp"].includes(mimeType)) {
      throw new Error("Only JPG, PNG and WEBP images are supported.");
    }

    image = image.replace(/\s/g, "");

    if (!/^[A-Za-z0-9+/]*={0,2}$/.test(image)) {
      throw new Error("Invalid image data.");
    }

    const size = Math.floor(image.length * 3 / 4);

    if (size > 8 * 1024 * 1024) {
      throw new Error("Image must be smaller than 8 MB.");
    }

    input.push({
      type: "image",
      data: image,
      mime_type: mimeType
    });
  }

  if (input.length === 0) {
    throw new Error("Please enter a message or attach an image.");
  }

  return input;
}

// AI Chat and Diagnose API
async function handleAI(req, res) {
  if (!ai) {
    return res.status(503).json({
      error: "Gemini API key is not configured in Render."
    });
  }

  try {
    const input = getUserInput(req.body || {});

    const request = {
      model: MODEL,
      input,
      system_instruction: SYSTEM_INSTRUCTION
    };

    const previousId = String(
      req.body.previousInteractionId || ""
    ).trim();

    if (previousId && previousId.length <= 200) {
      request.previous_interaction_id = previousId;
    }

    const result = await ai.interactions.create(request);

    const reply = result.output_text?.trim();

    if (!reply) {
      return res.status(502).json({
        error: "AI returned an empty response."
      });
    }

    return res.json({
      success: true,
      reply: reply,
      previousInteractionId: result.id || null,
      model: MODEL
    });

  } catch (error) {
    console.error("Gemini Error:", error);

    return res.status(502).json({
      success: false,
      error: error.message || "AI request failed."
    });
  }
}

// Home route
app.get("/", (req, res) => {
  res.json({
    message: "iFixxy Backend is running!",
    status: "online"
  });
});

// Health check
app.get("/health", (req, res) => {
  res.json({
    status: "ok",
    aiConfigured: Boolean(ai),
    model: MODEL
  });
});

// API routes
app.post("/api/chat", handleAI);
app.post("/api/diagnose", handleAI);

// Error handler
app.use((error, req, res, next) => {
  console.error(error);

  if (error.type === "entity.too.large") {
    return res.status(413).json({
      error: "Request is too large. Please use a smaller image."
    });
  }

  return res.status(500).json({
    error: "Internal server error."
  });
});

// Start server
app.listen(PORT, "0.0.0.0", () => {
  console.log("iFixxy Backend is running on port " + PORT);
  console.log("Gemini configured: " + Boolean(ai));
  console.log("Model: " + MODEL);
});