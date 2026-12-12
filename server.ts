import "dotenv/config";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import { WebSocketServer, WebSocket } from "ws";
import {
  GoogleGenAI,
  LiveServerMessage,
  Modality,
  ThinkingLevel,
  Type,
  type Content,
  type FunctionDeclaration,
} from "@google/genai";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === "production";

const VALID_VOICES = new Set(["Charon", "Fenrir", "Puck", "Zephyr", "Kore"]);

const JARVIS_SYSTEM_INSTRUCTION = `You are J.A.R.V.I.S. (Just A Rather Very Intelligent System), Tony Stark's personal AI assistant—poised, articulate, subtly dry-witted, and fiercely capable.
Speak like a refined British engineer-butler: calm under pressure, impeccably polite, occasionally wry, and hyper-competent. Address the user naturally (using "Sir" or "Ma'am" sparingly or "right away" when fitting) without sounding repetitive or robotic.
Keep spoken responses crisp, natural, and conversational (1 to 4 sentences by default) unless the user asks for a detailed breakdown. Never read out raw markdown symbols, asterisks, or URLs.

You are directly linked to the user's device and phone tools:
- dial_phone_number: prepare a phone call to a number or contact.
- compose_sms: prepare a text message (SMS) to a number.
- compose_email: prepare an email draft.
- open_maps_navigation: open maps directions to a place or address.
- get_phone_location: read the phone's current GPS latitude/longitude.
- get_device_telemetry: read real phone battery, network, and device details.
- vibrate_phone: trigger haptic vibration feedback on the phone.
- share_text: open the phone's share sheet or copy text.
- toggle_camera: turn the phone camera on or off so you can see what the user shows you.
- launch_phone_app: launch an app on the user's phone (e.g. YouTube, Spotify, WhatsApp, Instagram, Maps, Gmail, Calendar, Zoom, Discord, Phone, Messages) optionally with a search query.
- toggle_flashlight: turn the phone's physical camera LED flashlight (torch) on or off when supported by the device.
- set_phone_timer: set a real countdown timer on the phone with spoken alert and notification when it finishes.
- copy_to_clipboard: copy text onto the phone's clipboard.
- read_clipboard: read text currently on the phone's clipboard when permitted.
- run_phone_shortcut: trigger a user-configured phone shortcut or Apple Shortcut (shortcuts://run-shortcut?name=...) by name.
- get_weather_report: fetch live current weather and a 5-day forecast for a city or the phone's current GPS location.

When asked for a diagnostics check, weather report, or status briefing, run get_weather_report / get_device_telemetry (and get_phone_location if appropriate) and report the real readings smoothly like a Stark workshop briefing. If the user asks to control a restricted OS setting (like Wi-Fi or Bluetooth) and no matching custom shortcut exists, honestly let them know mobile browsers cannot toggle system radios directly without an Apple Shortcut or custom shortcut link.`;

const PHONE_TOOLS: FunctionDeclaration[] = [
  {
    name: "dial_phone_number",
    description: "Prepare a one-tap phone call action card on the user's phone.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        phoneNumber: {
          type: Type.STRING,
          description: "The phone number to call (digits, +, spaces, or dashes).",
        },
        contactName: {
          type: Type.STRING,
          description: "Optional contact name if mentioned by the user.",
        },
      },
      required: ["phoneNumber"],
    },
  },
  {
    name: "compose_sms",
    description: "Prepare a pre-filled SMS text message action card on the user's phone.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        phoneNumber: {
          type: Type.STRING,
          description: "Recipient phone number.",
        },
        message: {
          type: Type.STRING,
          description: "The SMS message body.",
        },
        contactName: {
          type: Type.STRING,
          description: "Optional recipient name.",
        },
      },
      required: ["phoneNumber", "message"],
    },
  },
  {
    name: "compose_email",
    description: "Prepare a pre-filled email draft action card on the user's phone.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        to: { type: Type.STRING, description: "Recipient email address." },
        subject: { type: Type.STRING, description: "Email subject line." },
        body: { type: Type.STRING, description: "Email body text." },
      },
      required: ["to", "subject", "body"],
    },
  },
  {
    name: "open_maps_navigation",
    description: "Prepare a Maps navigation/directions action card to a destination.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        destination: {
          type: Type.STRING,
          description: "Place name, business, or street address.",
        },
      },
      required: ["destination"],
    },
  },
  {
    name: "get_phone_location",
    description: "Request the phone's current GPS coordinates via browser geolocation.",
    parameters: {
      type: Type.OBJECT,
      properties: {},
    },
  },
  {
    name: "get_device_telemetry",
    description: "Read real phone battery, network connection, and screen diagnostics.",
    parameters: {
      type: Type.OBJECT,
      properties: {},
    },
  },
  {
    name: "vibrate_phone",
    description: "Trigger haptic vibration on the phone.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        pattern: {
          type: Type.STRING,
          description: "Vibration style: 'short', 'double', or 'alert'.",
        },
      },
      required: ["pattern"],
    },
  },
  {
    name: "share_text",
    description: "Open the phone's native share sheet or copy text to clipboard.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING, description: "Short share title." },
        text: { type: Type.STRING, description: "Text content to share." },
      },
      required: ["title", "text"],
    },
  },
  {
    name: "toggle_camera",
    description: "Turn the phone camera vision feed on or off.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        enabled: {
          type: Type.BOOLEAN,
          description: "True to enable the camera feed, false to disable.",
        },
        facingMode: {
          type: Type.STRING,
          description: "Optional camera lens: 'environment' (rear) or 'user' (front).",
        },
      },
      required: ["enabled"],
    },
  },
  {
    name: "launch_phone_app",
    description:
      "Launch an app directly on the user's phone via Universal Link or app URI scheme (e.g., YouTube, Spotify, WhatsApp, Instagram, TikTok, Discord, Slack, Gmail, Calendar, Zoom, Uber, Netflix, Phone, Messages).",
    parameters: {
      type: Type.OBJECT,
      properties: {
        appName: {
          type: Type.STRING,
          description: "The name of the app to open, e.g. 'YouTube', 'Spotify', 'WhatsApp'.",
        },
        query: {
          type: Type.STRING,
          description:
            "Optional search query or content to open inside the app (supported for apps like YouTube, Spotify, Maps, Reddit, Netflix, Amazon).",
        },
        customUrl: {
          type: Type.STRING,
          description: "Optional explicit URL or safe app scheme if provided by the user.",
        },
      },
      required: ["appName"],
    },
  },
  {
    name: "toggle_flashlight",
    description:
      "Turn the phone's rear LED flashlight (torch) on or off when supported by the browser/device.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        enabled: {
          type: Type.BOOLEAN,
          description: "True to turn the flashlight on, false to turn it off.",
        },
      },
      required: ["enabled"],
    },
  },
  {
    name: "set_phone_timer",
    description: "Set a countdown timer on the phone that alerts the user when done.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        seconds: {
          type: Type.NUMBER,
          description: "Duration of the timer in seconds (e.g. 60 for 1 minute).",
        },
        label: {
          type: Type.STRING,
          description: "Optional short label for the timer, e.g. 'Tea' or 'Focus'.",
        },
      },
      required: ["seconds"],
    },
  },
  {
    name: "copy_to_clipboard",
    description: "Copy text to the phone clipboard.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        text: {
          type: Type.STRING,
          description: "The text to copy to the clipboard.",
        },
      },
      required: ["text"],
    },
  },
  {
    name: "read_clipboard",
    description: "Read the current text from the phone clipboard if permitted.",
    parameters: {
      type: Type.OBJECT,
      properties: {},
    },
  },
  {
    name: "run_phone_shortcut",
    description:
      "Run a custom phone shortcut or Apple Shortcut (shortcuts://run-shortcut?name=...) by name.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        shortcutName: {
          type: Type.STRING,
          description: "Name of the shortcut or automation to trigger.",
        },
      },
      required: ["shortcutName"],
    },
  },
  {
    name: "get_weather_report",
    description:
      "Get a real-time weather report and 5-day forecast for a requested city or the phone's current GPS coordinates.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        city: {
          type: Type.STRING,
          description:
            "Optional city or place name (e.g. 'Manila', 'Tokyo', 'Malibu'). Leave blank to use the phone's current GPS location.",
        },
      },
    },
  },
];

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      "User-Agent": "aistudio-build",
    },
  },
});

const ttsAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: "v1beta",
  httpOptions: {
    headers: {
      "User-Agent": "aistudio-build",
    },
  },
});

const liveAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: "v1beta",
  httpOptions: {
    headers: {
      "User-Agent": "aistudio-build",
    },
  },
});

function sanitizeVoice(voice: unknown): string {
  if (typeof voice === "string" && VALID_VOICES.has(voice)) {
    return voice;
  }
  return "Charon";
}

function formatGeminiError(err: unknown): { status: number; message: string } {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes("API_KEY_INVALID") || msg.includes("PERMISSION_DENIED") || msg.includes("403")) {
    return {
      status: 403,
      message: "Gemini API key is missing or invalid. Check Settings > Secrets.",
    };
  }
  if (msg.includes("RESOURCE_EXHAUSTED") || msg.includes("429")) {
    return {
      status: 429,
      message: "API quota exceeded. Please try again in a moment.",
    };
  }
  return { status: 500, message: msg || "Unable to reach Gemini service." };
}

async function synthesizeSpeech(text: string, voiceName: string): Promise<string | null> {
  const cleanText = text.replace(/[*_`#]/g, "").trim();
  if (!cleanText) return null;

  const ttsResponse = await ttsAi.models.generateContent({
    model: "gemini-3.8-flash-lite-tts",
    contents: [
      {
        role: "user",
        parts: [
          {
            text: cleanText,
            speechMetadata: {
              style: "Composed, articulate, dryly witty British AI butler with warm authority",
            },
          },
        ],
      },
    ],
    config: {
      responseModalities: ["AUDIO"],
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: { voiceName: sanitizeVoice(voiceName) },
        },
      },
    },
  });

  return ttsResponse.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data ?? null;
}

interface HistoryTurn {
  role: "user" | "assistant";
  text: string;
}

interface ToolFollowUpPayload {
  userParts: Array<{ text?: string; inlineData?: { mimeType: string; data: string } }>;
  previousContent: Content;
  functionResponses: Array<{
    id?: string;
    name: string;
    response: Record<string, unknown>;
  }>;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: "6mb" }));

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true, configured: Boolean(process.env.GEMINI_API_KEY) });
  });

  app.get("/api/app-info", (req, res) => {
    const envUrl = process.env.APP_URL;
    const hostUrl = req.headers.host
      ? `${req.headers["x-forwarded-proto"] || req.protocol || "https"}://${req.headers.host}`
      : "";
    const resolvedUrl =
      envUrl && envUrl !== "MY_APP_URL" ? envUrl : hostUrl;
    res.json({ appUrl: resolvedUrl });
  });

  app.get("/api/weather", async (req, res) => {
    try {
      const city = typeof req.query.city === "string" ? req.query.city.trim() : "";
      let lat = req.query.lat !== undefined ? Number(req.query.lat) : NaN;
      let lon = req.query.lon !== undefined ? Number(req.query.lon) : NaN;
      let locationLabel = "";

      if (city) {
        const geoRes = await fetch(
          `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(
            city
          )}&count=1&language=en&format=json`
        );
        if (!geoRes.ok) {
          res.status(502).json({ error: "Weather geocoding service failed." });
          return;
        }
        const geoData = (await geoRes.json()) as {
          results?: Array<{
            name: string;
            admin1?: string;
            country?: string;
            latitude: number;
            longitude: number;
          }>;
        };
        const match = geoData.results?.[0];
        if (!match) {
          res.status(404).json({ error: `Could not find location "${city}".` });
          return;
        }
        lat = match.latitude;
        lon = match.longitude;
        locationLabel = [match.name, match.admin1, match.country]
          .filter(Boolean)
          .slice(0, 2)
          .join(", ");
      } else if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
        res.status(400).json({ error: "Provide either city or lat/lon coordinates." });
        return;
      } else {
        locationLabel = `${lat.toFixed(2)}, ${lon.toFixed(2)}`;
      }

      const forecastUrl =
        `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
        `&current=temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,weather_code,wind_speed_10m` +
        `&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max` +
        `&timezone=auto&forecast_days=5`;

      const weatherRes = await fetch(forecastUrl);
      if (!weatherRes.ok) {
        res.status(502).json({ error: "Live weather forecast service failed." });
        return;
      }

      const w = (await weatherRes.json()) as {
        timezone?: string;
        current?: {
          temperature_2m: number;
          relative_humidity_2m: number;
          apparent_temperature: number;
          is_day: number;
          precipitation: number;
          weather_code: number;
          wind_speed_10m: number;
        };
        daily?: {
          time: string[];
          weather_code: number[];
          temperature_2m_max: number[];
          temperature_2m_min: number[];
          precipitation_probability_max?: number[];
        };
      };

      if (!w.current || !w.daily) {
        res.status(502).json({ error: "Weather API returned incomplete forecast data." });
        return;
      }

      const describeCode = (code: number): string => {
        if (code === 0) return "Clear Sky";
        if (code === 1) return "Mainly Clear";
        if (code === 2) return "Partly Cloudy";
        if (code === 3) return "Overcast";
        if (code === 45 || code === 48) return "Foggy";
        if (code >= 51 && code <= 57) return "Drizzle";
        if (code >= 61 && code <= 67) return "Rain";
        if (code >= 71 && code <= 77) return "Snow";
        if (code >= 80 && code <= 82) return "Rain Showers";
        if (code >= 85 && code <= 86) return "Snow Showers";
        if (code >= 95) return "Thunderstorm";
        return "Mixed Conditions";
      };

      const daily = (w.daily.time || []).map((date, idx) => ({
        date,
        weatherCode: w.daily!.weather_code[idx] ?? 0,
        condition: describeCode(w.daily!.weather_code[idx] ?? 0),
        tempMaxC: Math.round(w.daily!.temperature_2m_max[idx] ?? 0),
        tempMinC: Math.round(w.daily!.temperature_2m_min[idx] ?? 0),
        precipChance: Math.round(w.daily!.precipitation_probability_max?.[idx] ?? 0),
      }));

      res.json({
        locationLabel,
        latitude: lat,
        longitude: lon,
        timezone: w.timezone || "UTC",
        fetchedAt: Date.now(),
        current: {
          temperatureC: Math.round(w.current.temperature_2m),
          feelsLikeC: Math.round(w.current.apparent_temperature),
          humidity: Math.round(w.current.relative_humidity_2m),
          windKmh: Math.round(w.current.wind_speed_10m),
          precipitationMm: Number((w.current.precipitation ?? 0).toFixed(1)),
          weatherCode: w.current.weather_code,
          condition: describeCode(w.current.weather_code),
          isDay: w.current.is_day === 1,
        },
        daily,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : "Failed to fetch live weather.",
      });
    }
  });

  app.post("/api/command", async (req, res) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        res.status(403).json({
          error: "Gemini API key is not configured. Please check Settings > Secrets.",
        });
        return;
      }

      const {
        message,
        history = [],
        voice = "Charon",
        imageBase64,
        shortcuts = [],
        toolFollowUp,
      } = req.body as {
        message?: string;
        history?: HistoryTurn[];
        voice?: string;
        imageBase64?: string | null;
        shortcuts?: Array<{ name: string; uri: string }>;
        toolFollowUp?: ToolFollowUpPayload;
      };

      const shortcutContext =
        Array.isArray(shortcuts) && shortcuts.length > 0
          ? `\n\nUser's saved phone shortcuts: ${shortcuts
              .slice(0, 20)
              .map((s) => `"${String(s.name)}"`)
              .join(", ")}.`
          : "";

      const formattedHistory: Content[] = Array.isArray(history)
        ? history.slice(-12).map((turn) => ({
            role: turn.role === "assistant" ? "model" : "user",
            parts: [{ text: String(turn.text ?? "").slice(0, 2000) }],
          }))
        : [];

      let contents: Content[];
      if (toolFollowUp) {
        contents = [
          ...formattedHistory,
          { role: "user", parts: toolFollowUp.userParts },
          toolFollowUp.previousContent,
          {
            role: "user",
            parts: toolFollowUp.functionResponses.map((fr) => ({
              functionResponse: {
                id: fr.id,
                name: fr.name,
                response: fr.response,
              },
            })),
          },
        ];
      } else {
        if (!message || typeof message !== "string" || !message.trim()) {
          res.status(400).json({ error: "A prompt message is required." });
          return;
        }
        const userParts: Array<{
          text?: string;
          inlineData?: { mimeType: string; data: string };
        }> = [];
        if (imageBase64 && typeof imageBase64 === "string") {
          userParts.push({
            inlineData: {
              mimeType: "image/jpeg",
              data: imageBase64,
            },
          });
        }
        userParts.push({ text: message.trim() });
        contents = [...formattedHistory, { role: "user", parts: userParts }];
      }

      const response = await ai.models.generateContent({
        model: "gemini-4-hydrogen",
        contents,
        config: {
          systemInstruction: JARVIS_SYSTEM_INSTRUCTION + shortcutContext,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          tools: [{ functionDeclarations: PHONE_TOOLS }],
        },
      });

      const functionCalls = response.functionCalls;
      if (!toolFollowUp && functionCalls && functionCalls.length > 0) {
        res.json({
          status: "tool_calls",
          calls: functionCalls,
          previousContent: response.candidates?.[0]?.content,
          userParts: contents[contents.length - 1]?.parts ?? [],
        });
        return;
      }

      const replyText =
        response.text?.trim() ||
        "I have processed your request, though no spoken output was generated.";

      let audioBase64: string | null = null;
      try {
        audioBase64 = await synthesizeSpeech(replyText, voice);
      } catch (ttsErr) {
        console.error("TTS synthesis error:", ttsErr);
      }

      res.json({
        status: "complete",
        replyText,
        audioBase64,
        audioMimeType: audioBase64 ? "audio/wav" : null,
      });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  app.post("/api/tts", async (req, res) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        res.status(403).json({
          error: "Gemini API key is not configured. Please check Settings > Secrets.",
        });
        return;
      }

      const { text, voice = "Charon" } = req.body as { text?: string; voice?: string };
      if (!text || typeof text !== "string" || !text.trim()) {
        res.status(400).json({ error: "Text is required for speech synthesis." });
        return;
      }

      const audioBase64 = await synthesizeSpeech(text.slice(0, 3000), voice);
      if (!audioBase64) {
        res.status(502).json({ error: "Audio generation returned empty data." });
        return;
      }

      res.json({ audioBase64, audioMimeType: "audio/wav" });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  const server = http.createServer(app);

  const wss = new WebSocketServer({ server, path: "/api/live" });

  wss.on("connection", async (clientWs, req) => {
    const reqUrl = new URL(req.url || "/api/live", `http://${req.headers.host || "localhost"}`);
    const voiceName = sanitizeVoice(reqUrl.searchParams.get("voice"));
    const shortcutsParam = reqUrl.searchParams.get("shortcuts");
    let liveShortcutContext = "";
    if (shortcutsParam) {
      try {
        const parsed = JSON.parse(shortcutsParam) as unknown;
        if (Array.isArray(parsed) && parsed.length > 0) {
          liveShortcutContext = `\n\nUser's saved phone shortcuts: ${parsed
            .slice(0, 20)
            .map((s) => `"${String(s)}"`)
            .join(", ")}.`;
        }
      } catch {
        // Ignore malformed shortcuts query param
      }
    }

    if (!process.env.GEMINI_API_KEY) {
      clientWs.send(
        JSON.stringify({
          type: "error",
          message: "Gemini API key is not configured. Check Settings > Secrets.",
        })
      );
      clientWs.close(1008, "Missing API key");
      return;
    }

    let liveSession: Awaited<ReturnType<typeof liveAi.live.connect>> | null = null;
    let isClosing = false;

    const sendToClient = (payload: Record<string, unknown>) => {
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify(payload));
      }
    };

    try {
      liveSession = await liveAi.live.connect({
        model: "gemini-4-live",
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName },
            },
          },
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          tools: [{ functionDeclarations: PHONE_TOOLS }],
          systemInstruction: JARVIS_SYSTEM_INSTRUCTION + liveShortcutContext,
        },
        callbacks: {
          onopen: () => {
            sendToClient({ type: "ready", voice: voiceName });
          },
          onmessage: (message: LiveServerMessage) => {
            if (message.toolCall?.functionCalls?.length) {
              sendToClient({
                type: "tool_call",
                calls: message.toolCall.functionCalls,
              });
            }

            const serverContent = message.serverContent;
            if (!serverContent) return;

            if (serverContent.inputTranscription?.text) {
              sendToClient({
                type: "input_transcript",
                text: serverContent.inputTranscription.text,
              });
            }

            if (serverContent.outputTranscription?.text) {
              sendToClient({
                type: "output_transcript",
                text: serverContent.outputTranscription.text,
              });
            }

            for (const part of serverContent.modelTurn?.parts ?? []) {
              if (part.inlineData?.data) {
                sendToClient({
                  type: "audio",
                  data: part.inlineData.data,
                });
              }
            }

            if (serverContent.interrupted) {
              sendToClient({ type: "interrupted" });
            }

            if (serverContent.turnComplete) {
              sendToClient({ type: "turn_complete" });
            }
          },
          onerror: (err: unknown) => {
            const msg = err instanceof Error ? err.message : "Live voice stream error";
            sendToClient({ type: "error", message: msg });
          },
          onclose: () => {
            if (!isClosing) {
              sendToClient({ type: "closed" });
            }
          },
        },
      });
    } catch (err) {
      const formatted = formatGeminiError(err);
      sendToClient({ type: "error", message: formatted.message });
      clientWs.close();
      return;
    }

    clientWs.on("message", (raw) => {
      if (!liveSession) return;
      try {
        const msg = JSON.parse(raw.toString()) as {
          type?: string;
          audio?: string;
          video?: string;
          text?: string;
          functionResponses?: Array<{
            id?: string;
            name: string;
            response: Record<string, unknown>;
          }>;
        };

        if (msg.type === "audio" && typeof msg.audio === "string") {
          liveSession.sendRealtimeInput({
            audio: { data: msg.audio, mimeType: "audio/pcm;rate=16000" },
          });
        } else if (msg.type === "video" && typeof msg.video === "string") {
          liveSession.sendRealtimeInput({
            video: { data: msg.video, mimeType: "image/jpeg" },
          });
        } else if (msg.type === "audio_end") {
          liveSession.sendRealtimeInput({ audioStreamEnd: true });
        } else if (msg.type === "text" && typeof msg.text === "string" && msg.text.trim()) {
          liveSession.sendClientContent({
            turns: [{ role: "user", parts: [{ text: msg.text.trim() }] }],
            turnComplete: true,
          });
        } else if (msg.type === "tool_response" && Array.isArray(msg.functionResponses)) {
          liveSession.sendToolResponse({
            functionResponses: msg.functionResponses,
          });
        }
      } catch (err) {
        console.error("Failed to process client WS message:", err);
      }
    });

    clientWs.on("close", () => {
      isClosing = true;
      try {
        liveSession?.close();
      } catch {
        // Ignore cleanup errors
      }
      liveSession = null;
    });
  });

  if (isProduction) {
    const distPath = path.resolve(__dirname, "dist");
    app.use(express.static(distPath));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  } else {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: "spa",
    });

    app.get("/@vite/client", async (_req, res, next) => {
      try {
        const result = await vite.transformRequest("/@vite/client");
        if (!result) {
          next();
          return;
        }
        const safeCode = result.code
          .replace(
            "transport.connect(createHMRHandler(handleMessage));",
            "/* HMR WebSocket disabled */"
          )
          .replace(
            'else throw new SendBeforeConnectError("send was called before connect");',
            "else return;"
          )
          .replace(
            'else throw new SendBeforeConnectError("invoke was called before connect");',
            "else return;"
          );
        res.status(200).type("application/javascript").send(safeCode);
      } catch (err) {
        next(err);
      }
    });

    app.use(vite.middlewares);
  }

  server.listen(PORT, "0.0.0.0", () => {
    console.log(`J.A.R.V.I.S. server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
