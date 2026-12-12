import type {
  CustomPhoneShortcut,
  TranscriptMessage,
  WeatherReport,
} from "../types/jarvis";
import type { IncomingFunctionCall } from "./phoneTools";
import { resolveAppLaunch } from "./appLauncher";

export interface OfflineResolution {
  replyText: string;
  toolCalls: IncomingFunctionCall[];
  needsCloud?: boolean;
}

function safeEvaluateMath(raw: string): number | null {
  const cleaned = raw
    .toLowerCase()
    .replace(/\bplus\b/g, "+")
    .replace(/\bminus\b/g, "-")
    .replace(/\btimes\b|\bmultiplied by\b/g, "*")
    .replace(/\bdivided by\b|\bover\b/g, "/")
    .replace(/[^0-9+\-*/().%\s]/g, " ")
    .trim();

  if (!cleaned || !/\d/.test(cleaned) || !/[+\-*/%]/.test(cleaned)) {
    return null;
  }

  // Tokenize safely (recursive descent parser, never eval/Function)
  const tokens = cleaned.match(/\d+(?:\.\d+)?|[+\-*/()%]/g);
  if (!tokens || tokens.length < 3) return null;

  let pos = 0;
  const peek = () => tokens[pos];
  const consume = () => tokens[pos++];

  const parseFactor = (): number => {
    const tok = peek();
    if (tok === "(") {
      consume();
      const val = parseExpr();
      if (peek() === ")") consume();
      return val;
    }
    if (tok === "-") {
      consume();
      return -parseFactor();
    }
    if (tok && /^\d/.test(tok)) {
      consume();
      return Number(tok);
    }
    throw new Error("Invalid math factor");
  };

  const parseTerm = (): number => {
    let val = parseFactor();
    while (peek() === "*" || peek() === "/" || peek() === "%") {
      const op = consume();
      const right = parseFactor();
      if (op === "*") val *= right;
      else if (op === "/") {
        if (right === 0) throw new Error("Division by zero");
        val /= right;
      } else {
        val %= right;
      }
    }
    return val;
  };

  const parseExpr = (): number => {
    let val = parseTerm();
    while (peek() === "+" || peek() === "-") {
      const op = consume();
      const right = parseTerm();
      val = op === "+" ? val + right : val - right;
    }
    return val;
  };

  try {
    const result = parseExpr();
    if (pos !== tokens.length || !Number.isFinite(result)) return null;
    return Math.round(result * 100000) / 100000;
  } catch {
    return null;
  }
}

function parseTimerSeconds(text: string): number | null {
  const lower = text.toLowerCase();
  const match = lower.match(
    /(\d+(?:\.\d+)?)\s*(hours?|hrs?|hr|h|minutes?|mins?|min|m|seconds?|secs?|sec|s)\b/
  );
  if (!match) return null;
  const amount = Number(match[1]);
  if (!Number.isFinite(amount) || amount <= 0) return null;
  const unit = match[2];
  if (unit.startsWith("h")) return Math.round(amount * 3600);
  if (unit.startsWith("m")) return Math.round(amount * 60);
  return Math.round(amount);
}

function searchSavedHistory(
  query: string,
  history: TranscriptMessage[]
): string | null {
  if (history.length === 0) {
    return "Your local conversation archive on this phone is empty so far, Sir.";
  }

  const lower = query.toLowerCase();

  if (
    /\b(last|recent|latest)\b.*\b(said|asked|message|command|reply|response)\b/.test(
      lower
    ) ||
    /\bwhat did i just say\b/.test(lower)
  ) {
    const recentUser = [...history].reverse().find((m) => m.role === "user");
    const recentJarvis = [...history]
      .reverse()
      .find((m) => m.role === "assistant");
    if (!recentUser && !recentJarvis) {
      return "No saved messages were found on this device.";
    }
    const parts: string[] = [];
    if (recentUser) parts.push(`You last said: "${recentUser.text}".`);
    if (recentJarvis) parts.push(`And I replied: "${recentJarvis.text}".`);
    return parts.join(" ");
  }

  if (
    /\b(everything i said|all i said|my history|what did we talk about|recap|summarize)\b/.test(
      lower
    )
  ) {
    const userLines = history
      .filter((m) => m.role === "user")
      .slice(-5)
      .map((m, idx) => `${idx + 1}. "${m.text}"`);
    if (userLines.length === 0) {
      return "You haven't recorded any commands in local history yet.";
    }
    return `Here are your ${userLines.length} most recent commands saved on this phone: ${userLines.join(
      " "
    )}`;
  }

  // Keyword search across saved local transcript
  const keywordMatch = lower.match(
    /(?:about|mention|search|find|remember|said about)\s+(.+)/
  );
  if (keywordMatch) {
    const needle = keywordMatch[1].replace(/[?.!]/g, "").trim();
    if (needle.length >= 2) {
      const hits = history.filter((m) =>
        m.text.toLowerCase().includes(needle)
      );
      if (hits.length === 0) {
        return `I checked your ${history.length} saved local messages, and none mentioned "${needle}".`;
      }
      const latest = hits[hits.length - 1];
      return `I found ${hits.length} saved ${
        hits.length === 1 ? "message" : "messages"
      } mentioning "${needle}". Most recent (${
        latest.role === "user" ? "you" : "J.A.R.V.I.S."
      }): "${latest.text}".`;
    }
  }

  return null;
}

export function resolveOfflineCommand(
  rawText: string,
  history: TranscriptMessage[],
  shortcuts: CustomPhoneShortcut[],
  cachedWeather: WeatherReport | null = null
): OfflineResolution {
  const text = rawText.trim();
  const lower = text.toLowerCase();

  // 1. Time & Date
  if (/\b(what time|current time|time is it)\b/.test(lower)) {
    const now = new Date().toLocaleTimeString([], {
      hour: "numeric",
      minute: "2-digit",
    });
    return { replyText: `It is currently ${now}, Sir.`, toolCalls: [] };
  }

  if (/\b(what date|today'?s date|what day is it)\b/.test(lower)) {
    const today = new Date().toLocaleDateString([], {
      weekday: "long",
      month: "long",
      day: "numeric",
      year: "numeric",
    });
    return { replyText: `Today is ${today}, Sir.`, toolCalls: [] };
  }

  // 2. Flashlight / Torch
  if (/\b(flashlight|torch)\b/.test(lower)) {
    const turnOff = /\b(off|disable|stop|close|kill)\b/.test(lower);
    return {
      replyText: turnOff
        ? "Turning off your phone flashlight now."
        : "Engaging your phone flashlight now.",
      toolCalls: [
        {
          id: `off-${Date.now()}`,
          name: "toggle_flashlight",
          args: { enabled: !turnOff },
        },
      ],
    };
  }

  // 3. Camera toggle
  if (/\b(camera|vision|front camera|rear camera)\b/.test(lower)) {
    const turnOff = /\b(off|disable|stop|close)\b/.test(lower);
    const facing = /\b(front|selfie)\b/.test(lower) ? "user" : "environment";
    return {
      replyText: turnOff
        ? "Standing down camera vision."
        : "Activating phone camera vision now.",
      toolCalls: [
        {
          id: `off-${Date.now()}`,
          name: "toggle_camera",
          args: { enabled: !turnOff, facingMode: facing },
        },
      ],
    };
  }

  // 4. Countdown Timer
  if (/\b(timer|countdown|alarm)\b/.test(lower)) {
    const seconds = parseTimerSeconds(lower);
    if (seconds) {
      const labelMatch = text.match(/\bfor\s+([a-zA-Z0-9\s]{2,24})$/i);
      const label =
        labelMatch && !/\d+\s*(sec|min|hour|hr|s|m|h)/i.test(labelMatch[1])
          ? labelMatch[1].trim()
          : "Offline Timer";
      return {
        replyText: `Countdown timer set for ${seconds} seconds, Sir.`,
        toolCalls: [
          {
            id: `off-${Date.now()}`,
            name: "set_phone_timer",
            args: { seconds, label },
          },
        ],
      };
    }
  }

  // 5. Device Status / Battery / Telemetry
  if (/\b(battery|power|status|diagnostics|telemetry|briefing)\b/.test(lower)) {
    return {
      replyText: "Running local device diagnostics now.",
      toolCalls: [
        {
          id: `off-${Date.now()}`,
          name: "get_device_telemetry",
          args: {},
        },
      ],
    };
  }

  // 6. Haptics
  if (/\b(vibrate|haptic|buzz)\b/.test(lower)) {
    return {
      replyText: "Triggering haptic pulse on your phone.",
      toolCalls: [
        {
          id: `off-${Date.now()}`,
          name: "vibrate_phone",
          args: { pattern: "double" },
        },
      ],
    };
  }

  // 7. Call a phone number
  const callMatch = text.match(/^(?:call|dial)\s+([+\d\s().-]{3,})/i);
  if (callMatch) {
    const num = callMatch[1].trim();
    return {
      replyText: `Preparing a one-tap call to ${num} on your phone.`,
      toolCalls: [
        {
          id: `off-${Date.now()}`,
          name: "dial_phone_number",
          args: { phoneNumber: num },
        },
      ],
    };
  }

  // 8. Saved Custom Shortcut or App Launch
  const shortcutMatch = shortcuts.find(
    (s) =>
      lower === `run ${s.name.toLowerCase()}` ||
      lower.includes(s.name.toLowerCase())
  );
  if (shortcutMatch) {
    return {
      replyText: `Running your "${shortcutMatch.name}" shortcut now.`,
      toolCalls: [
        {
          id: `off-${Date.now()}`,
          name: "run_phone_shortcut",
          args: { shortcutName: shortcutMatch.name },
        },
      ],
    };
  }

  const openMatch = text.match(/^(?:open|launch|start)\s+(.+)/i);
  if (openMatch) {
    const appTarget = openMatch[1].replace(/[?.!]/g, "").trim();
    const resolved = resolveAppLaunch(appTarget);
    return {
      replyText: resolved.found
        ? `Launching ${resolved.displayName} on your phone.`
        : `Preparing launch link for ${appTarget}.`,
      toolCalls: [
        {
          id: `off-${Date.now()}`,
          name: "launch_phone_app",
          args: { appName: appTarget },
        },
      ],
    };
  }

  // 9. Cached Offline Weather Check
  if (/\b(weather|forecast|temperature|rain|umbrella|climate)\b/.test(lower)) {
    if (cachedWeather) {
      const updatedTime = new Date(cachedWeather.fetchedAt).toLocaleTimeString([], {
        hour: "numeric",
        minute: "2-digit",
      });
      const today = cachedWeather.daily[0];
      const highLow = today
        ? ` Today's high is ${today.tempMaxC}°C and low is ${today.tempMinC}°C with a ${today.precipChance}% chance of precipitation.`
        : "";
      return {
        replyText: `You're currently offline, Sir, so here is your last saved weather report for ${cachedWeather.locationLabel} from ${updatedTime}: ${cachedWeather.current.condition}, ${cachedWeather.current.temperatureC}°C (feels like ${cachedWeather.current.feelsLikeC}°C), humidity ${cachedWeather.current.humidity}%, and wind at ${cachedWeather.current.windKmh} km/h.${highLow}`,
        toolCalls: [],
      };
    }
    return {
      replyText:
        "I don't have a saved weather forecast on this phone yet, and I'm currently offline. I've queued your weather request for as soon as you're back online.",
      toolCalls: [],
      needsCloud: true,
    };
  }

  // 10. Recall / Search Conversation History
  const historyAnswer = searchSavedHistory(text, history);
  if (historyAnswer) {
    return { replyText: historyAnswer, toolCalls: [] };
  }

  // 10. Quick Offline Arithmetic
  const mathValue = safeEvaluateMath(text);
  if (mathValue !== null) {
    return {
      replyText: `The answer is ${mathValue}, Sir.`,
      toolCalls: [],
    };
  }

  // 11. Conversational greetings offline
  if (/^(hi|hello|hey|hey jarvis|jarvis|good morning|good evening)\b/i.test(lower)) {
    return {
      replyText:
        "At your service, Sir. I'm operating in local offline mode — I can still control your flashlight, timers, apps, diagnostics, and recall everything you've said.",
      toolCalls: [],
    };
  }

  // 12. Needs cloud Gemini (offer queue)
  return {
    replyText:
      "You're currently offline, Sir. I've queued that prompt to run with full Gemini intelligence as soon as your connection returns. While offline, you can ask me about anything in your saved history, set timers, toggle your flashlight, or launch phone apps.",
    toolCalls: [],
    needsCloud: true,
  };
}

export function speakOfflineText(
  text: string,
  muted: boolean,
  onStart: () => void,
  onEnd: () => void
): boolean {
  if (
    muted ||
    typeof window === "undefined" ||
    typeof window.speechSynthesis === "undefined"
  ) {
    onEnd();
    return false;
  }

  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    const voices = window.speechSynthesis.getVoices();
    const britishOrEnglish =
      voices.find((v) => /en-GB/i.test(v.lang)) ||
      voices.find((v) => /en/i.test(v.lang));
    if (britishOrEnglish) {
      utterance.voice = britishOrEnglish;
    }
    utterance.rate = 1.02;
    utterance.pitch = 0.96;
    utterance.onstart = onStart;
    utterance.onend = onEnd;
    utterance.onerror = onEnd;
    window.speechSynthesis.speak(utterance);
    return true;
  } catch {
    onEnd();
    return false;
  }
}

export function stopOfflineSpeech(): void {
  if (typeof window !== "undefined" && typeof window.speechSynthesis !== "undefined") {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Ignore synthesis cancel errors
    }
  }
}
