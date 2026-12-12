import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Volume2,
  VolumeX,
  Radio,
  AlertCircle,
  Camera,
  CameraOff,
  SwitchCamera,
  WifiOff,
  ExternalLink,
  X,
  Activity,
  Lock,
  Delete,
  Timer,
  CloudSun,
} from "lucide-react";
import { JarvisCoreVisualizer } from "./components/JarvisCoreVisualizer";
import { TranscriptPanel } from "./components/TranscriptPanel";
import { PhoneControlPanel } from "./components/PhoneControlPanel";
import { PWAInstallButton } from "./components/PWAInstallButton";
import { PhoneConnectModal } from "./components/PhoneConnectModal";
import { useWakeWord } from "./hooks/useWakeWord";
import { useOnlineStatus } from "./hooks/usePWAInstall";
import {
  base64Pcm24kToFloat32,
  base64ToArrayBuffer,
  computeAnalyserRmsDb,
  float32To16kPcmBase64,
  playHudTone,
} from "./lib/audio";
import {
  executePhoneToolCalls,
  fetchWeatherReport,
  getCurrentLocation,
  triggerHaptic,
  type IncomingFunctionCall,
} from "./lib/phoneTools";
import {
  resolveOfflineCommand,
  speakOfflineText,
  stopOfflineSpeech,
} from "./lib/offlineEngine";
import {
  VOICE_PROFILES,
  type ActiveTimer,
  type AssistantState,
  type CustomPhoneShortcut,
  type PhoneActionCard,
  type TranscriptMessage,
  type VoiceProfileId,
  type WeatherReport,
} from "./types/jarvis";

const STORAGE_MESSAGES_KEY = "jarvis_transcript_v1";
const STORAGE_VOICE_KEY = "jarvis_voice_v1";
const STORAGE_WAKE_KEY = "jarvis_wakeword_v1";
const STORAGE_SHORTCUTS_KEY = "jarvis_shortcuts_v1";
const STORAGE_PIN_KEY = "jarvis_pin_v1";
const STORAGE_LOCKED_KEY = "jarvis_locked_v1";
const STORAGE_OFFLINE_QUEUE_KEY = "jarvis_offline_queue_v1";
const STORAGE_WEATHER_KEY = "jarvis_weather_v1";

function createMessageId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function formatDuration(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export default function App() {
  const isOnline = useOnlineStatus();
  const [assistantState, setAssistantState] = useState<AssistantState>("standby");
  const [selectedVoice, setSelectedVoice] = useState<VoiceProfileId>(() => {
    const saved = localStorage.getItem(STORAGE_VOICE_KEY);
    if (saved && VOICE_PROFILES.some((v) => v.id === saved)) {
      return saved as VoiceProfileId;
    }
    return "Charon";
  });
  const [wakeWordEnabled, setWakeWordEnabled] = useState<boolean>(() => {
    return localStorage.getItem(STORAGE_WAKE_KEY) === "true";
  });
  const [isOutputMuted, setIsOutputMuted] = useState(false);
  const [messages, setMessages] = useState<TranscriptMessage[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_MESSAGES_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed.slice(-40);
      }
    } catch {
      // Ignore invalid local storage
    }
    return [];
  });
  const [phoneActions, setPhoneActions] = useState<PhoneActionCard[]>([]);
  const [mobileTab, setMobileTab] = useState<"core" | "phone" | "transcript">("core");
  const [rightPanelTab, setRightPanelTab] = useState<"transcript" | "phone">("transcript");
  const [phoneModalOpen, setPhoneModalOpen] = useState(false);

  // Full Phone Control Deck state
  const [shortcuts, setShortcuts] = useState<CustomPhoneShortcut[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_SHORTCUTS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // Ignore invalid local storage
    }
    return [];
  });
  const [timers, setTimers] = useState<ActiveTimer[]>([]);
  const [flashlightEnabled, setFlashlightEnabled] = useState(false);
  const [latestCoords, setLatestCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [notificationPermission, setNotificationPermission] = useState<
    NotificationPermission | "unsupported"
  >(() => {
    if (typeof Notification === "undefined") return "unsupported";
    return Notification.permission;
  });
  const [pinCode, setPinCode] = useState<string | null>(() => {
    const saved = localStorage.getItem(STORAGE_PIN_KEY);
    return saved && saved.length >= 4 ? saved : null;
  });
  const [isLocked, setIsLocked] = useState<boolean>(() => {
    const savedPin = localStorage.getItem(STORAGE_PIN_KEY);
    if (!savedPin || savedPin.length < 4) return false;
    return localStorage.getItem(STORAGE_LOCKED_KEY) !== "false";
  });
  const [pinInput, setPinInput] = useState("");
  const [pinError, setPinError] = useState(false);
  const [queuedPrompts, setQueuedPrompts] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_OFFLINE_QUEUE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed.filter((x) => typeof x === "string");
      }
    } catch {
      // Ignore invalid local storage
    }
    return [];
  });
  const [weatherReport, setWeatherReport] = useState<WeatherReport | null>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_WEATHER_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as WeatherReport;
        if (parsed && parsed.current) return parsed;
      }
    } catch {
      // Ignore invalid weather cache
    }
    return null;
  });
  const [weatherLoading, setWeatherLoading] = useState(false);

  // Camera state
  const [cameraEnabled, setCameraEnabled] = useState(false);
  const [cameraFacing, setCameraFacing] = useState<"environment" | "user">("environment");

  const [liveUserDraft, setLiveUserDraft] = useState("");
  const [liveAssistantDraft, setLiveAssistantDraft] = useState("");
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [replayingId, setReplayingId] = useState<string | null>(null);
  const [sessionSeconds, setSessionSeconds] = useState(0);
  const [inputDb, setInputDb] = useState(-60);
  const [batteryPercent, setBatteryPercent] = useState<number | null>(null);

  // Refs for audio & video pipelines
  const wsRef = useRef<WebSocket | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const outputCtxRef = useRef<AudioContext | null>(null);
  const inputAnalyserRef = useRef<AnalyserNode | null>(null);
  const outputAnalyserRef = useRef<AnalyserNode | null>(null);
  const outputGainRef = useRef<GainNode | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const activeSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const nextStartTimeRef = useRef<number>(0);

  const videoStreamRef = useRef<MediaStream | null>(null);
  const torchStreamRef = useRef<MediaStream | null>(null);
  const videoElRef = useRef<HTMLVideoElement | null>(null);
  const captureCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null);
  const autostartAttemptedRef = useRef(false);
  const offlineRecRef = useRef<{ stop: () => void; abort: () => void } | null>(null);
  const sendCommandRef = useRef<((text: string, source?: "voice" | "text") => Promise<void>) | null>(
    null
  );

  const userDraftRef = useRef("");
  const assistantDraftRef = useRef("");
  const stateRef = useRef<AssistantState>("standby");
  const mutedRef = useRef(false);
  const messagesRef = useRef<TranscriptMessage[]>(messages);
  const shortcutsRef = useRef<CustomPhoneShortcut[]>(shortcuts);
  const weatherRef = useRef<WeatherReport | null>(weatherReport);

  stateRef.current = assistantState;
  mutedRef.current = isOutputMuted;
  messagesRef.current = messages;
  shortcutsRef.current = shortcuts;
  weatherRef.current = weatherReport;

  useEffect(() => {
    localStorage.setItem(STORAGE_VOICE_KEY, selectedVoice);
  }, [selectedVoice]);

  useEffect(() => {
    localStorage.setItem(STORAGE_WAKE_KEY, String(wakeWordEnabled));
  }, [wakeWordEnabled]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_MESSAGES_KEY, JSON.stringify(messages.slice(-40)));
    } catch {
      // Ignore quota errors
    }
  }, [messages]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_SHORTCUTS_KEY, JSON.stringify(shortcuts));
    } catch {
      // Ignore quota errors
    }
  }, [shortcuts]);

  useEffect(() => {
    if (pinCode) {
      localStorage.setItem(STORAGE_PIN_KEY, pinCode);
      localStorage.setItem(STORAGE_LOCKED_KEY, String(isLocked));
    } else {
      localStorage.removeItem(STORAGE_PIN_KEY);
      localStorage.removeItem(STORAGE_LOCKED_KEY);
    }
  }, [pinCode, isLocked]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_OFFLINE_QUEUE_KEY, JSON.stringify(queuedPrompts));
    } catch {
      // Ignore quota errors
    }
  }, [queuedPrompts]);

  useEffect(() => {
    if (!weatherReport) return;
    try {
      localStorage.setItem(STORAGE_WEATHER_KEY, JSON.stringify(weatherReport));
    } catch {
      // Ignore quota errors
    }
  }, [weatherReport]);

  // Read real device battery when supported by the browser
  useEffect(() => {
    const nav = navigator as unknown as {
      getBattery?: () => Promise<{
        level: number;
        addEventListener: (ev: string, cb: () => void) => void;
        removeEventListener: (ev: string, cb: () => void) => void;
      }>;
    };
    if (typeof nav.getBattery !== "function") return;
    let batteryObj: Awaited<ReturnType<NonNullable<typeof nav.getBattery>>> | null = null;
    const syncBattery = () => {
      if (batteryObj) {
        setBatteryPercent(Math.round(batteryObj.level * 100));
      }
    };
    nav
      .getBattery()
      .then((b) => {
        batteryObj = b;
        syncBattery();
        b.addEventListener("levelchange", syncBattery);
      })
      .catch(() => {});
    return () => {
      batteryObj?.removeEventListener("levelchange", syncBattery);
    };
  }, []);

  // Screen Wake Lock so phone doesn't dim/lock during voice or wake-word sessions
  useEffect(() => {
    const nav = navigator as unknown as {
      wakeLock?: { request: (type: "screen") => Promise<{ release: () => Promise<void> }> };
    };
    const shouldHold = assistantState !== "standby" || wakeWordEnabled || cameraEnabled;

    if (!shouldHold) {
      if (wakeLockRef.current) {
        wakeLockRef.current.release().catch(() => {});
        wakeLockRef.current = null;
      }
      return;
    }

    if (nav.wakeLock && !wakeLockRef.current) {
      nav.wakeLock
        .request("screen")
        .then((sentinel) => {
          wakeLockRef.current = sentinel;
        })
        .catch(() => {});
    }

    return () => {
      if (!shouldHold && wakeLockRef.current) {
        wakeLockRef.current.release().catch(() => {});
        wakeLockRef.current = null;
      }
    };
  }, [assistantState, wakeWordEnabled, cameraEnabled]);

  // Camera lifecycle & 1 FPS frame capture for Gemini Live
  const stopCamera = useCallback(() => {
    if (videoStreamRef.current) {
      for (const track of videoStreamRef.current.getTracks()) {
        track.stop();
      }
      videoStreamRef.current = null;
    }
    if (videoElRef.current) {
      videoElRef.current.srcObject = null;
    }
    setCameraEnabled(false);
  }, []);

  const startCamera = useCallback(
    async (facing: "environment" | "user"): Promise<boolean> => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error("Camera access is not supported in this browser.");
        }
        if (videoStreamRef.current) {
          for (const track of videoStreamRef.current.getTracks()) {
            track.stop();
          }
        }
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: facing },
            width: { ideal: 640 },
            height: { ideal: 480 },
          },
          audio: false,
        });
        videoStreamRef.current = stream;
        setCameraFacing(facing);
        setCameraEnabled(true);
        return true;
      } catch (err) {
        setErrorBanner(
          err instanceof Error
            ? err.message
            : "Camera permission was denied or unavailable."
        );
        stopCamera();
        return false;
      }
    },
    [stopCamera]
  );

  useEffect(() => {
    if (cameraEnabled && videoElRef.current && videoStreamRef.current) {
      videoElRef.current.srcObject = videoStreamRef.current;
      videoElRef.current.play().catch(() => {});
    }
  }, [cameraEnabled, cameraFacing]);

  const captureCameraJpegBase64 = useCallback((): string | null => {
    const video = videoElRef.current;
    if (!cameraEnabled || !video || video.readyState < 2) return null;
    if (!captureCanvasRef.current) {
      captureCanvasRef.current = document.createElement("canvas");
    }
    const canvas = captureCanvasRef.current;
    const targetW = 640;
    const ratio = video.videoHeight && video.videoWidth ? video.videoHeight / video.videoWidth : 0.75;
    canvas.width = targetW;
    canvas.height = Math.round(targetW * ratio);
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL("image/jpeg", 0.72);
    return dataUrl.split(",")[1] || null;
  }, [cameraEnabled]);

  // Stream 1 FPS camera frames to Live API while both Live & Camera are active
  useEffect(() => {
    if (!cameraEnabled || assistantState === "standby") return;
    const interval = window.setInterval(() => {
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        const frame = captureCameraJpegBase64();
        if (frame) {
          wsRef.current.send(JSON.stringify({ type: "video", video: frame }));
        }
      }
    }, 1000);
    return () => window.clearInterval(interval);
  }, [cameraEnabled, assistantState, captureCameraJpegBase64]);

  const handleToggleCamera = useCallback(
    async (enabled: boolean, facing?: "environment" | "user"): Promise<boolean> => {
      if (!enabled) {
        stopCamera();
        return true;
      }
      return startCamera(facing || cameraFacing);
    },
    [cameraFacing, startCamera, stopCamera]
  );

  const stopFlashlight = useCallback(() => {
    if (torchStreamRef.current) {
      for (const track of torchStreamRef.current.getTracks()) {
        try {
          track.applyConstraints({
            advanced: [{ torch: false } as MediaTrackConstraintSet],
          }).catch(() => {});
        } catch {
          // Ignore constraint cleanup errors
        }
        track.stop();
      }
      torchStreamRef.current = null;
    }
    setFlashlightEnabled(false);
  }, []);

  const handleToggleFlashlight = useCallback(
    async (enabled: boolean): Promise<{ ok: boolean; error?: string }> => {
      if (!enabled) {
        stopFlashlight();
        return { ok: true };
      }
      try {
        let track =
          torchStreamRef.current?.getVideoTracks()[0] ||
          (cameraFacing === "environment"
            ? videoStreamRef.current?.getVideoTracks()[0]
            : undefined);

        if (!track) {
          if (!navigator.mediaDevices?.getUserMedia) {
            return {
              ok: false,
              error: "Flashlight access is not available in this browser.",
            };
          }
          const stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: "environment" } },
            audio: false,
          });
          torchStreamRef.current = stream;
          track = stream.getVideoTracks()[0];
        }

        if (!track) {
          stopFlashlight();
          return { ok: false, error: "No rear camera found for flashlight." };
        }

        const capabilities =
          typeof track.getCapabilities === "function"
            ? (track.getCapabilities() as MediaTrackCapabilities & { torch?: boolean })
            : {};

        if (!capabilities.torch) {
          stopFlashlight();
          return {
            ok: false,
            error:
              "Device torch constraint is not supported by this browser (common on iOS Safari).",
          };
        }

        await track.applyConstraints({
          advanced: [{ torch: true } as MediaTrackConstraintSet],
        });
        setFlashlightEnabled(true);
        return { ok: true };
      } catch (err) {
        stopFlashlight();
        return {
          ok: false,
          error:
            err instanceof Error
              ? err.message
              : "Unable to enable phone flashlight.",
        };
      }
    },
    [cameraFacing, stopFlashlight]
  );

  const handleStartTimer = useCallback((seconds: number, label: string) => {
    const newTimer: ActiveTimer = {
      id: createMessageId(),
      label: label || "Timer",
      durationSeconds: seconds,
      endsAt: Date.now() + seconds * 1000,
    };
    setTimers((prev) => [...prev, newTimer]);
  }, []);

  const handleAddActionCard = useCallback((card: PhoneActionCard) => {
    setPhoneActions((prev) => [card, ...prev].slice(0, 6));
  }, []);

  // Ensure output AudioContext + Analyser + Gain exist
  const ensureOutputAudio = useCallback(async () => {
    if (!outputCtxRef.current || outputCtxRef.current.state === "closed") {
      const AudioCtx = window.AudioContext;
      const ctx = new AudioCtx({ sampleRate: 24000 });
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.72;
      const gain = ctx.createGain();
      gain.gain.value = mutedRef.current ? 0 : 1;
      analyser.connect(gain);
      gain.connect(ctx.destination);

      outputCtxRef.current = ctx;
      outputAnalyserRef.current = analyser;
      outputGainRef.current = gain;
    }

    if (outputCtxRef.current.state === "suspended") {
      await outputCtxRef.current.resume();
    }
    return outputCtxRef.current;
  }, []);

  useEffect(() => {
    if (outputGainRef.current && outputCtxRef.current) {
      outputGainRef.current.gain.setTargetAtTime(
        isOutputMuted ? 0 : 1,
        outputCtxRef.current.currentTime,
        0.02
      );
    }
  }, [isOutputMuted]);

  const stopAllOutputAudio = useCallback(() => {
    stopOfflineSpeech();
    for (const source of activeSourcesRef.current) {
      try {
        source.stop();
        source.disconnect();
      } catch {
        // Ignore already-stopped nodes
      }
    }
    activeSourcesRef.current.clear();
    nextStartTimeRef.current = 0;
  }, []);

  const playActivationChime = useCallback(async () => {
    try {
      const ctx = await ensureOutputAudio();
      if (!outputGainRef.current || mutedRef.current) return;
      playHudTone(ctx, outputGainRef.current, "activate");
    } catch {
      // Ignore chime errors
    }
  }, [ensureOutputAudio]);

  const schedulePcm24kChunk = useCallback(
    async (base64Pcm: string) => {
      const ctx = await ensureOutputAudio();
      const analyser = outputAnalyserRef.current;
      if (!analyser) return;

      const samples = base64Pcm24kToFloat32(base64Pcm);
      if (samples.length === 0) return;

      const audioBuffer = ctx.createBuffer(1, samples.length, 24000);
      audioBuffer.getChannelData(0).set(samples);

      const source = ctx.createBufferSource();
      source.buffer = audioBuffer;
      source.connect(analyser);

      const now = ctx.currentTime;
      if (nextStartTimeRef.current < now) {
        nextStartTimeRef.current = now + 0.035;
      }

      const startAt = nextStartTimeRef.current;
      nextStartTimeRef.current = startAt + audioBuffer.duration;

      activeSourcesRef.current.add(source);
      source.onended = () => {
        activeSourcesRef.current.delete(source);
        if (activeSourcesRef.current.size === 0 && stateRef.current === "speaking") {
          if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
            setAssistantState("listening");
          } else {
            setAssistantState("standby");
          }
        }
      };

      setAssistantState("speaking");
      source.start(startAt);
    },
    [ensureOutputAudio]
  );

  const playWavBase64 = useCallback(
    async (base64Wav: string): Promise<void> => {
      stopAllOutputAudio();
      const ctx = await ensureOutputAudio();
      const analyser = outputAnalyserRef.current;
      if (!analyser) return;

      const arrayBuffer = base64ToArrayBuffer(base64Wav);
      const decoded = await ctx.decodeAudioData(arrayBuffer);

      return new Promise((resolve) => {
        const source = ctx.createBufferSource();
        source.buffer = decoded;
        source.connect(analyser);
        activeSourcesRef.current.add(source);
        setAssistantState("speaking");

        source.onended = () => {
          activeSourcesRef.current.delete(source);
          if (activeSourcesRef.current.size === 0) {
            setAssistantState(
              wsRef.current && wsRef.current.readyState === WebSocket.OPEN
                ? "listening"
                : "standby"
            );
          }
          resolve();
        };

        source.start(0);
      });
    },
    [ensureOutputAudio, stopAllOutputAudio]
  );

  const commitDrafts = useCallback(() => {
    const uText = userDraftRef.current.trim();
    const aText = assistantDraftRef.current.trim();

    if (uText || aText) {
      setMessages((prev) => {
        const next = [...prev];
        if (uText) {
          next.push({
            id: createMessageId(),
            role: "user",
            text: uText,
            timestamp: Date.now(),
            source: "voice",
          });
        }
        if (aText) {
          next.push({
            id: createMessageId(),
            role: "assistant",
            text: aText,
            timestamp: Date.now(),
            source: "voice",
          });
        }
        return next;
      });
    }

    userDraftRef.current = "";
    assistantDraftRef.current = "";
    setLiveUserDraft("");
    setLiveAssistantDraft("");
  }, []);

  const stopLiveSession = useCallback(() => {
    commitDrafts();

    if (offlineRecRef.current) {
      try {
        offlineRecRef.current.abort();
      } catch {
        // Ignore offline recognizer cleanup errors
      }
      offlineRecRef.current = null;
    }

    if (processorRef.current) {
      try {
        processorRef.current.disconnect();
        processorRef.current.onaudioprocess = null;
      } catch {
        // Ignore cleanup errors
      }
      processorRef.current = null;
    }

    if (mediaStreamRef.current) {
      for (const track of mediaStreamRef.current.getTracks()) {
        track.stop();
      }
      mediaStreamRef.current = null;
    }

    if (inputCtxRef.current && inputCtxRef.current.state !== "closed") {
      inputCtxRef.current.close().catch(() => {});
      inputCtxRef.current = null;
    }
    inputAnalyserRef.current = null;

    if (wsRef.current) {
      try {
        wsRef.current.close();
      } catch {
        // Ignore close errors
      }
      wsRef.current = null;
    }

    stopAllOutputAudio();
    setInputDb(-60);
    setAssistantState("standby");
  }, [commitDrafts, stopAllOutputAudio]);

  const startOfflineVoiceSession = useCallback(async () => {
    type SpeechRecCtor = new () => {
      continuous: boolean;
      interimResults: boolean;
      lang: string;
      onresult: ((e: {
        resultIndex: number;
        results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>;
      }) => void) | null;
      onerror: ((e: { error?: string }) => void) | null;
      onend: (() => void) | null;
      start: () => void;
      stop: () => void;
      abort: () => void;
    };

    const win = window as unknown as {
      SpeechRecognition?: SpeechRecCtor;
      webkitSpeechRecognition?: SpeechRecCtor;
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;

    if (!SpeechRec) {
      setErrorBanner(
        "Offline browser speech recognition is unavailable here. Type your command below — J.A.R.V.I.S. will execute local phone tools and speak replies offline."
      );
      setAssistantState("standby");
      return;
    }

    try {
      await ensureOutputAudio();
      const recognition = new SpeechRec();
      recognition.continuous = false;
      recognition.interimResults = true;
      recognition.lang = "en-US";
      offlineRecRef.current = recognition;

      let finalText = "";
      setAssistantState("listening");
      playActivationChime();

      recognition.onresult = (event) => {
        let interim = "";
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const item = event.results[i];
          const text = item[0]?.transcript || "";
          if (item.isFinal) {
            finalText += ` ${text}`;
          } else {
            interim += text;
          }
        }
        const preview = `${finalText} ${interim}`.trim();
        userDraftRef.current = preview;
        setLiveUserDraft(preview);
      };

      recognition.onerror = (ev) => {
        offlineRecRef.current = null;
        userDraftRef.current = "";
        setLiveUserDraft("");
        if (ev.error === "network") {
          setErrorBanner(
            "This browser's speech recognizer requires internet unless an offline voice pack is installed. You can still type commands below in offline mode."
          );
        } else if (ev.error && ev.error !== "aborted" && ev.error !== "no-speech") {
          setErrorBanner(`Offline voice error: ${ev.error}`);
        }
        setAssistantState("standby");
      };

      recognition.onend = () => {
        offlineRecRef.current = null;
        const spoken = finalText.trim() || userDraftRef.current.trim();
        userDraftRef.current = "";
        setLiveUserDraft("");
        if (spoken && sendCommandRef.current) {
          sendCommandRef.current(spoken, "voice");
        } else if (stateRef.current === "listening") {
          setAssistantState("standby");
        }
      };

      recognition.start();
    } catch {
      offlineRecRef.current = null;
      setErrorBanner("Unable to start offline speech recognition.");
      setAssistantState("standby");
    }
  }, [ensureOutputAudio, playActivationChime]);

  const startLiveSession = useCallback(async () => {
    if (stateRef.current !== "standby") return;

    setErrorBanner(null);

    if (!navigator.onLine) {
      await startOfflineVoiceSession();
      return;
    }

    setAssistantState("connecting");

    try {
      await ensureOutputAudio();

      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error("Microphone access is not available in this browser.");
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      mediaStreamRef.current = stream;

      const inputCtx = new window.AudioContext({ sampleRate: 16000 });
      if (inputCtx.state === "suspended") {
        await inputCtx.resume();
      }
      inputCtxRef.current = inputCtx;

      const source = inputCtx.createMediaStreamSource(stream);
      const analyser = inputCtx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.72;
      inputAnalyserRef.current = analyser;

      const processor = inputCtx.createScriptProcessor(4096, 1, 1);
      processorRef.current = processor;

      const silentSink = inputCtx.createGain();
      silentSink.gain.value = 0;

      source.connect(analyser);
      analyser.connect(processor);
      processor.connect(silentSink);
      silentSink.connect(inputCtx.destination);

      const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
      const shortcutNames = shortcutsRef.current.map((s) => s.name);
      const wsUrl = `${protocol}//${window.location.host}/api/live?voice=${encodeURIComponent(
        selectedVoice
      )}${
        shortcutNames.length > 0
          ? `&shortcuts=${encodeURIComponent(JSON.stringify(shortcutNames))}`
          : ""
      }`;
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      processor.onaudioprocess = (event) => {
        if (ws.readyState !== WebSocket.OPEN) return;
        const channel = event.inputBuffer.getChannelData(0);
        const base64Pcm = float32To16kPcmBase64(channel, inputCtx.sampleRate, 16000);
        ws.send(JSON.stringify({ type: "audio", audio: base64Pcm }));
      };

      ws.onmessage = async (event) => {
        try {
          const msg = JSON.parse(event.data) as {
            type: string;
            text?: string;
            data?: string;
            message?: string;
            calls?: IncomingFunctionCall[];
          };

          if (msg.type === "ready") {
            setAssistantState("listening");
            playActivationChime();
          } else if (msg.type === "tool_call" && Array.isArray(msg.calls)) {
            if (!mutedRef.current) {
              playHudTone(outputCtxRef.current, outputGainRef.current, "action");
            }
            const functionResponses = await executePhoneToolCalls(msg.calls, {
              shortcuts: shortcutsRef.current,
              onAddActionCard: handleAddActionCard,
              onToggleCamera: handleToggleCamera,
              onToggleFlashlight: handleToggleFlashlight,
              onStartTimer: handleStartTimer,
              onWeatherReport: (report) => {
                setWeatherReport(report);
                setLatestCoords({ lat: report.latitude, lng: report.longitude });
              },
            });
            if (ws.readyState === WebSocket.OPEN) {
              ws.send(
                JSON.stringify({ type: "tool_response", functionResponses })
              );
            }
          } else if (msg.type === "input_transcript" && msg.text) {
            userDraftRef.current += msg.text;
            setLiveUserDraft(userDraftRef.current);
          } else if (msg.type === "output_transcript" && msg.text) {
            if (userDraftRef.current.trim()) {
              const userText = userDraftRef.current.trim();
              userDraftRef.current = "";
              setLiveUserDraft("");
              setMessages((prev) => [
                ...prev,
                {
                  id: createMessageId(),
                  role: "user",
                  text: userText,
                  timestamp: Date.now(),
                  source: "voice",
                },
              ]);
            }
            assistantDraftRef.current += msg.text;
            setLiveAssistantDraft(assistantDraftRef.current);
          } else if (msg.type === "audio" && msg.data) {
            schedulePcm24kChunk(msg.data);
          } else if (msg.type === "interrupted") {
            stopAllOutputAudio();
            commitDrafts();
            setAssistantState("listening");
          } else if (msg.type === "turn_complete") {
            commitDrafts();
            if (activeSourcesRef.current.size === 0) {
              setAssistantState("listening");
            }
          } else if (msg.type === "error") {
            setErrorBanner(msg.message || "Voice connection encountered an error.");
            stopLiveSession();
          } else if (msg.type === "closed") {
            stopLiveSession();
          }
        } catch (err) {
          console.error("WS parse error:", err);
        }
      };

      ws.onerror = () => {
        setErrorBanner("Unable to establish live voice connection.");
        stopLiveSession();
      };

      ws.onclose = () => {
        if (stateRef.current !== "standby") {
          stopLiveSession();
        }
      };
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : "Microphone access was denied or unavailable.";
      setErrorBanner(msg);
      stopLiveSession();
    }
  }, [
    commitDrafts,
    ensureOutputAudio,
    handleAddActionCard,
    handleStartTimer,
    handleToggleCamera,
    handleToggleFlashlight,
    playActivationChime,
    schedulePcm24kChunk,
    selectedVoice,
    startOfflineVoiceSession,
    stopAllOutputAudio,
    stopLiveSession,
  ]);

  const {
    supported: wakeWordSupported,
    isListeningForWake,
    wakeError,
    clearWakeError,
  } = useWakeWord({
    enabled: wakeWordEnabled && !isLocked,
    paused: assistantState !== "standby" || isLocked,
    onWakeDetected: () => {
      startLiveSession();
    },
  });

  // Auto-start voice listening when launched via Power Button / Shortcut (?autostart=voice)
  useEffect(() => {
    if (autostartAttemptedRef.current || isLocked) return;
    const params = new URLSearchParams(window.location.search);
    if (params.get("autostart") === "voice" || window.location.hash === "#talk") {
      autostartAttemptedRef.current = true;
      startLiveSession();
    }
  }, [isLocked, startLiveSession]);

  // Monitor countdown timers and fire haptic, sound, and browser notifications
  useEffect(() => {
    if (timers.length === 0) return;
    const interval = window.setInterval(() => {
      const now = Date.now();
      const expired = timers.filter((t) => t.endsAt <= now);
      if (expired.length === 0) return;

      setTimers((prev) => prev.filter((t) => t.endsAt > now));
      triggerHaptic("alert");
      if (!mutedRef.current) {
        ensureOutputAudio()
          .then((ctx) => {
            if (outputGainRef.current) {
              playHudTone(ctx, outputGainRef.current, "action");
            }
          })
          .catch(() => {});
      }

      for (const timer of expired) {
        const alertText = `Timer complete: ${timer.label}.`;
        setMessages((prev) => [
          ...prev,
          {
            id: createMessageId(),
            role: "assistant",
            text: alertText,
            timestamp: Date.now(),
            source: "text",
          },
        ]);
        if (typeof Notification !== "undefined" && Notification.permission === "granted") {
          try {
            new Notification("J.A.R.V.I.S. Timer", { body: timer.label });
          } catch {
            // Ignore notification errors in restricted contexts
          }
        }
      }
    }, 500);
    return () => window.clearInterval(interval);
  }, [ensureOutputAudio, timers]);

  useEffect(() => {
    if (assistantState === "standby") {
      setSessionSeconds(0);
      return;
    }

    const startTime = Date.now();
    const timer = window.setInterval(() => {
      setSessionSeconds(Math.floor((Date.now() - startTime) / 1000));
      const activeAnalyser =
        stateRef.current === "speaking"
          ? outputAnalyserRef.current
          : inputAnalyserRef.current;
      const { db } = computeAnalyserRmsDb(activeAnalyser);
      setInputDb(Math.round(db));
    }, 250);

    return () => window.clearInterval(timer);
  }, [assistantState]);

  useEffect(() => {
    return () => {
      stopLiveSession();
      stopCamera();
      stopFlashlight();
    };
  }, [stopCamera, stopFlashlight, stopLiveSession]);

  const handleMicToggle = () => {
    if (assistantState === "standby") {
      startLiveSession();
    } else {
      if (!mutedRef.current) {
        playHudTone(outputCtxRef.current, outputGainRef.current, "standby");
      }
      stopLiveSession();
    }
  };

  const handleInterrupt = () => {
    stopAllOutputAudio();
    commitDrafts();
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      setAssistantState("listening");
    } else {
      setAssistantState("standby");
    }
  };

  const runOfflineTurn = useCallback(
    async (text: string, source: "voice" | "text" = "text") => {
      const userMsg: TranscriptMessage = {
        id: createMessageId(),
        role: "user",
        text,
        timestamp: Date.now(),
        source,
      };
      setMessages((prev) => [...prev, userMsg]);
      setAssistantState("thinking");

      const resolution = resolveOfflineCommand(
        text,
        messagesRef.current,
        shortcutsRef.current,
        weatherRef.current
      );

      let finalReply = resolution.replyText;

      if (resolution.toolCalls.length > 0) {
        const toolResults = await executePhoneToolCalls(resolution.toolCalls, {
          shortcuts: shortcutsRef.current,
          onAddActionCard: handleAddActionCard,
          onToggleCamera: handleToggleCamera,
          onToggleFlashlight: handleToggleFlashlight,
          onStartTimer: handleStartTimer,
          onWeatherReport: (report) => {
            setWeatherReport(report);
            setLatestCoords({ lat: report.latitude, lng: report.longitude });
          },
        });

        const telemetryRes = toolResults.find(
          (r) => r.name === "get_device_telemetry"
        );
        if (telemetryRes) {
          const b = telemetryRes.response.battery as
            | { supported?: boolean; levelPercent?: number; charging?: boolean }
            | undefined;
          const battStr = b?.supported
            ? `Battery is at ${b.levelPercent}%${b.charging ? " and charging" : ""}.`
            : "Battery sensor readout is unavailable in this browser.";
          finalReply = `Offline diagnostics complete, Sir. ${battStr} Network status is currently offline.`;
        }

        const torchRes = toolResults.find((r) => r.name === "toggle_flashlight");
        if (torchRes && torchRes.response.ok === false && torchRes.response.error) {
          finalReply = String(torchRes.response.error);
        }
      }

      if (resolution.needsCloud) {
        setQueuedPrompts((prev) => [...prev, text].slice(-10));
      }

      setMessages((prev) => [
        ...prev,
        {
          id: createMessageId(),
          role: "assistant",
          text: finalReply,
          timestamp: Date.now(),
          source,
        },
      ]);

      speakOfflineText(
        finalReply,
        mutedRef.current,
        () => setAssistantState("speaking"),
        () => setAssistantState("standby")
      );
    },
    [
      handleAddActionCard,
      handleStartTimer,
      handleToggleCamera,
      handleToggleFlashlight,
    ]
  );

  const handleSendCommand = async (
    text: string,
    source: "voice" | "text" = "text"
  ) => {
    setErrorBanner(null);

    if (!navigator.onLine) {
      await runOfflineTurn(text, source);
      return;
    }

    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      stopAllOutputAudio();
      setMessages((prev) => [
        ...prev,
        {
          id: createMessageId(),
          role: "user",
          text,
          timestamp: Date.now(),
          source,
        },
      ]);
      setAssistantState("thinking");
      wsRef.current.send(JSON.stringify({ type: "text", text }));
      return;
    }

    const userMsg: TranscriptMessage = {
      id: createMessageId(),
      role: "user",
      text,
      timestamp: Date.now(),
      source,
    };
    const historySnapshot = messagesRef.current.map((m) => ({
      role: m.role,
      text: m.text,
    }));

    setMessages((prev) => [...prev, userMsg]);
    setAssistantState("thinking");

    try {
      await ensureOutputAudio();
      const imageBase64 = captureCameraJpegBase64();
      const res = await fetch("/api/command", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: text,
          history: historySnapshot,
          voice: selectedVoice,
          imageBase64,
          shortcuts: shortcutsRef.current.map((s) => ({
            name: s.name,
            uri: s.uri,
          })),
        }),
      });

      let data = (await res.json()) as {
        status?: string;
        calls?: IncomingFunctionCall[];
        previousContent?: unknown;
        userParts?: unknown;
        replyText?: string;
        audioBase64?: string | null;
        error?: string;
      };

      if (!res.ok) {
        throw new Error(data.error || "Request failed.");
      }

      if (data.status === "tool_calls" && Array.isArray(data.calls)) {
        const functionResponses = await executePhoneToolCalls(data.calls, {
          shortcuts: shortcutsRef.current,
          onAddActionCard: handleAddActionCard,
          onToggleCamera: handleToggleCamera,
          onToggleFlashlight: handleToggleFlashlight,
          onStartTimer: handleStartTimer,
          onWeatherReport: (report) => {
            setWeatherReport(report);
            setLatestCoords({ lat: report.latitude, lng: report.longitude });
          },
        });

        const followRes = await fetch("/api/command", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            history: historySnapshot,
            voice: selectedVoice,
            shortcuts: shortcutsRef.current.map((s) => ({
              name: s.name,
              uri: s.uri,
            })),
            toolFollowUp: {
              userParts: data.userParts,
              previousContent: data.previousContent,
              functionResponses,
            },
          }),
        });

        data = await followRes.json();
        if (!followRes.ok) {
          throw new Error(data.error || "Follow-up request failed.");
        }
      }

      const replyText = data.replyText || "Done.";
      setMessages((prev) => [
        ...prev,
        {
          id: createMessageId(),
          role: "assistant",
          text: replyText,
          timestamp: Date.now(),
          source,
        },
      ]);

      if (data.audioBase64) {
        await playWavBase64(data.audioBase64);
      } else {
        setAssistantState("standby");
      }
    } catch (err) {
      if (!navigator.onLine) {
        await runOfflineTurn(text, source);
        return;
      }
      const msg = err instanceof Error ? err.message : "Failed to reach J.A.R.V.I.S.";
      setErrorBanner(msg);
      setAssistantState("standby");
    }
  };

  sendCommandRef.current = handleSendCommand;

  const handleReplayMessage = async (msg: TranscriptMessage) => {
    setErrorBanner(null);
    if (!navigator.onLine) {
      setReplayingId(msg.id);
      speakOfflineText(
        msg.text,
        mutedRef.current,
        () => setAssistantState("speaking"),
        () => {
          setAssistantState("standby");
          setReplayingId(null);
        }
      );
      return;
    }
    setReplayingId(msg.id);
    try {
      await ensureOutputAudio();
      const res = await fetch("/api/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: msg.text,
          voice: selectedVoice,
        }),
      });
      const data = (await res.json()) as { audioBase64?: string; error?: string };
      if (!res.ok || !data.audioBase64) {
        throw new Error(data.error || "Speech synthesis failed.");
      }
      await playWavBase64(data.audioBase64);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : "Unable to replay audio.");
    } finally {
      setReplayingId(null);
    }
  };

  const handleVoiceChange = (voice: VoiceProfileId) => {
    setSelectedVoice(voice);
    if (assistantState !== "standby") {
      stopLiveSession();
    }
  };

  const toggleWakeWord = () => {
    clearWakeError();
    if (!wakeWordSupported) {
      setErrorBanner(
        "Wake-word detection uses the Web Speech API, which is available in Chrome, Edge, and Safari."
      );
      return;
    }
    setWakeWordEnabled((prev) => !prev);
  };

  const handleRequestLocation = async () => {
    const loc = await getCurrentLocation();
    if (
      loc.available === true &&
      typeof loc.latitude === "number" &&
      typeof loc.longitude === "number"
    ) {
      setLatestCoords({ lat: loc.latitude, lng: loc.longitude });
    } else if (typeof loc.error === "string") {
      setErrorBanner(loc.error);
    }
  };

  const handleRequestNotifications = async () => {
    if (typeof Notification === "undefined") {
      setNotificationPermission("unsupported");
      return;
    }
    try {
      const perm = await Notification.requestPermission();
      setNotificationPermission(perm);
    } catch {
      // Ignore permission dialog cancellation
    }
  };

  const handleAddShortcut = (name: string, uri: string) => {
    setShortcuts((prev) => [
      { id: createMessageId(), name, uri, createdAt: Date.now() },
      ...prev,
    ]);
  };

  const handleRemoveShortcut = (id: string) => {
    setShortcuts((prev) => prev.filter((s) => s.id !== id));
  };

  const handleSetPinLock = (pin: string | null) => {
    setPinCode(pin);
    if (!pin) {
      setIsLocked(false);
    }
  };

  const handleLockNow = () => {
    if (!pinCode) return;
    stopLiveSession();
    stopCamera();
    stopFlashlight();
    setPinInput("");
    setPinError(false);
    setIsLocked(true);
  };

  const handlePinDigit = (digit: string) => {
    if (!pinCode) return;
    const next = `${pinInput}${digit}`.slice(0, pinCode.length);
    setPinError(false);
    setPinInput(next);
    if (next.length === pinCode.length) {
      if (next === pinCode) {
        triggerHaptic("short");
        setIsLocked(false);
        setPinInput("");
      } else {
        triggerHaptic("alert");
        setPinError(true);
        window.setTimeout(() => setPinInput(""), 350);
      }
    }
  };

  const handleFetchWeather = async (city?: string) => {
    setErrorBanner(null);
    if (!navigator.onLine) {
      if (weatherRef.current) {
        setRightPanelTab("phone");
        setMobileTab("phone");
      } else {
        setErrorBanner("Live weather requires an internet connection.");
      }
      return;
    }

    setWeatherLoading(true);
    try {
      let res;
      if (city && city.trim()) {
        res = await fetchWeatherReport({ city: city.trim() });
      } else {
        const gps = await getCurrentLocation();
        if (
          gps.available === true &&
          typeof gps.latitude === "number" &&
          typeof gps.longitude === "number"
        ) {
          setLatestCoords({ lat: gps.latitude, lng: gps.longitude });
          res = await fetchWeatherReport({
            lat: gps.latitude,
            lon: gps.longitude,
          });
        } else {
          res = {
            ok: false as const,
            error:
              typeof gps.error === "string"
                ? `${gps.error} Enter a city in the Weather box instead.`
                : "Phone GPS unavailable. Enter a city in the Weather box instead.",
          };
        }
      }

      if (res.ok) {
        setWeatherReport(res.report);
        setLatestCoords({
          lat: res.report.latitude,
          lng: res.report.longitude,
        });
        triggerHaptic("short");
      } else {
        setErrorBanner(res.error);
      }
    } finally {
      setWeatherLoading(false);
    }
  };

  const handleSpeakWeather = () => {
    const r = weatherRef.current;
    if (!r) {
      handleSendCommand("Give me a weather report.");
      return;
    }
    const today = r.daily[0];
    const summary = `Weather report for ${r.locationLabel}: currently ${r.current.condition} at ${r.current.temperatureC} degrees Celsius, feels like ${r.current.feelsLikeC}, humidity ${r.current.humidity} percent, wind ${r.current.windKmh} kilometers per hour.${
      today
        ? ` Today's high is ${today.tempMaxC} and low is ${today.tempMinC} with a ${today.precipChance} percent chance of precipitation.`
        : ""
    }`;

    if (!navigator.onLine) {
      setMessages((prev) => [
        ...prev,
        {
          id: createMessageId(),
          role: "assistant",
          text: summary,
          timestamp: Date.now(),
          source: "text",
        },
      ]);
      speakOfflineText(
        summary,
        mutedRef.current,
        () => setAssistantState("speaking"),
        () => setAssistantState("standby")
      );
      return;
    }

    handleSendCommand(
      `Deliver a brief spoken J.A.R.V.I.S. weather briefing using this live forecast for ${r.locationLabel}: ${r.current.condition}, ${r.current.temperatureC}°C (feels like ${r.current.feelsLikeC}°C), humidity ${r.current.humidity}%, wind ${r.current.windKmh} km/h${
        today
          ? `, high ${today.tempMaxC}°C / low ${today.tempMinC}°C, rain chance ${today.precipChance}%`
          : ""
      }.`
    );
  };

  const activeError = errorBanner || wakeError;
  const latestAction = phoneActions[0] ?? null;

  return (
    <div className="min-h-screen lg:h-screen flex flex-col bg-[#06090F] text-slate-100 overflow-x-hidden lg:overflow-hidden">
      {/* Top Navigation Bar (Strict 3-Zone Contract) */}
      <header className="h-14 shrink-0 border-b border-slate-800/80 bg-[#080C14]/90 px-4 sm:px-6 flex items-center justify-between gap-8">
        <div className="font-display text-lg font-bold tracking-[0.14em] text-cyan-300 whitespace-nowrap shrink-0">
          J.A.R.V.I.S.
        </div>

        <nav
          aria-label="Voice profiles"
          className="hidden md:flex items-center gap-5 text-xs font-medium"
        >
          {VOICE_PROFILES.map((profile) => {
            const active = selectedVoice === profile.id;
            return (
              <button
                key={profile.id}
                type="button"
                onClick={() => handleVoiceChange(profile.id)}
                title={`${profile.label} — ${profile.tone}`}
                className={`py-1 border-b-2 transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-cyan-400 ${
                  active
                    ? "border-cyan-400 text-cyan-200"
                    : "border-transparent text-slate-400 hover:text-slate-200"
                }`}
              >
                {profile.label}
              </button>
            );
          })}
        </nav>

        <div className="flex items-center shrink-0">
          <PWAInstallButton onOpenPhoneModal={() => setPhoneModalOpen(true)} />
        </div>
      </header>

      {/* Mobile 3-Tab Switcher (Core, Phone Deck, Transcript) */}
      <div className="lg:hidden px-4 pt-3 flex items-center gap-2 shrink-0">
        <div className="w-full grid grid-cols-3 gap-1 p-1 rounded-lg bg-[#0B111C] border border-slate-800/80">
          <button
            type="button"
            onClick={() => setMobileTab("core")}
            className={`min-h-[44px] rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
              mobileTab === "core"
                ? "bg-cyan-500/15 text-cyan-200 border border-cyan-400/35"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            Voice Core
          </button>
          <button
            type="button"
            onClick={() => setMobileTab("phone")}
            className={`min-h-[44px] rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
              mobileTab === "phone"
                ? "bg-cyan-500/15 text-cyan-200 border border-cyan-400/35"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            Phone {timers.length > 0 ? `(${timers.length})` : ""}
          </button>
          <button
            type="button"
            onClick={() => setMobileTab("transcript")}
            className={`min-h-[44px] rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
              mobileTab === "transcript"
                ? "bg-cyan-500/15 text-cyan-200 border border-cyan-400/35"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            Transcript {phoneActions.length > 0 ? `(${phoneActions.length})` : ""}
          </button>
        </div>
      </div>

      {/* Error Strip */}
      {activeError && (
        <div
          role="alert"
          className="bg-rose-950/50 border-b border-rose-500/30 px-4 sm:px-6 py-2.5 flex items-center justify-between gap-4 text-xs text-rose-200"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
            <span>{activeError}</span>
          </div>
          <button
            type="button"
            onClick={() => {
              setErrorBanner(null);
              clearWakeError();
            }}
            className="text-rose-300 hover:text-white underline whitespace-nowrap shrink-0 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Main Asymmetric Split Console */}
      <main className="flex-1 min-h-0 w-full max-w-[1440px] mx-auto px-4 sm:px-6 py-4 sm:py-5 grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Left/Center Stage: Glowing Acoustic Core & Phone Hardware Controls */}
        <section
          aria-label="Audio-reactive assistant core"
          className={`lg:col-span-7 ${
            mobileTab === "core" ? "flex" : "hidden lg:flex"
          } flex-col justify-between bg-[#090E18] border border-slate-800/80 rounded-xl p-4 sm:p-6 relative overflow-hidden`}
        >
          {/* Workspace Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2 text-slate-400">
              <span className="font-display font-semibold text-slate-200">
                Voice Core
              </span>
              <span aria-hidden="true" className="text-slate-600">
                ·
              </span>
              <span>{selectedVoice}</span>
              {wakeWordEnabled && (
                <>
                  <span aria-hidden="true" className="text-slate-600">
                    ·
                  </span>
                  <span className="text-cyan-300">
                    {assistantState === "standby"
                      ? isListeningForWake
                        ? "Say 'Hey Jarvis'"
                        : "Wake word ready"
                      : "Live session"}
                  </span>
                </>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  handleSendCommand(
                    "Run a brief Stark-style status briefing using my current device telemetry."
                  )
                }
                disabled={assistantState === "thinking"}
                className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-amber-500/35 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20 disabled:opacity-40 transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-400"
              >
                <Activity className="w-3.5 h-3.5 text-amber-300" />
                <span>Briefing</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setRightPanelTab("phone");
                  setMobileTab("phone");
                  handleFetchWeather(weatherReport?.locationLabel?.split(",")[0]);
                }}
                disabled={weatherLoading}
                className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-cyan-400/35 bg-cyan-500/10 text-cyan-200 hover:bg-cyan-500/20 disabled:opacity-40 transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-400"
              >
                <CloudSun className="w-3.5 h-3.5 text-cyan-300" />
                <span>Weather</span>
              </button>

              <button
                type="button"
                onClick={toggleWakeWord}
                aria-pressed={wakeWordEnabled}
                className={`min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-400 ${
                  wakeWordEnabled
                    ? "bg-cyan-500/15 border-cyan-400/50 text-cyan-200 hover:bg-cyan-500/25"
                    : "bg-[#0F1726] border-slate-800 text-slate-300 hover:border-slate-700 hover:text-slate-100"
                }`}
              >
                <Radio
                  className={`w-3.5 h-3.5 ${
                    isListeningForWake ? "text-cyan-300" : "text-slate-400"
                  }`}
                />
                <span>
                  {wakeWordEnabled ? "Hey Jarvis Armed" : "Wake Word"}
                </span>
              </button>

              <button
                type="button"
                onClick={() => handleToggleCamera(!cameraEnabled)}
                aria-pressed={cameraEnabled}
                className={`min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-400 ${
                  cameraEnabled
                    ? "bg-sky-500/15 border-sky-400/50 text-sky-200 hover:bg-sky-500/25"
                    : "bg-[#0F1726] border-slate-800 text-slate-300 hover:border-slate-700 hover:text-slate-100"
                }`}
              >
                {cameraEnabled ? (
                  <>
                    <Camera className="w-3.5 h-3.5 text-sky-300" />
                    <span>Camera On</span>
                  </>
                ) : (
                  <>
                    <CameraOff className="w-3.5 h-3.5 text-slate-400" />
                    <span>Camera</span>
                  </>
                )}
              </button>

              {/* Mobile voice selector */}
              <div className="flex md:hidden">
                <label htmlFor="mobile-voice-select" className="sr-only">
                  Voice profile
                </label>
                <select
                  id="mobile-voice-select"
                  value={selectedVoice}
                  onChange={(e) => handleVoiceChange(e.target.value as VoiceProfileId)}
                  className="min-h-[38px] bg-[#0F1726] border border-slate-800 rounded-lg px-2 py-1 text-xs text-slate-200"
                >
                  {VOICE_PROFILES.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* Live Phone Camera Vision PiP */}
          {cameraEnabled && (
            <div className="mt-3 flex items-center justify-between gap-3 p-2.5 rounded-xl bg-[#0B1220] border border-sky-500/30">
              <div className="flex items-center gap-3 min-w-0">
                <video
                  ref={videoElRef}
                  muted
                  playsInline
                  autoPlay
                  className="w-24 h-16 rounded-lg object-cover bg-black border border-slate-700 shrink-0"
                />
                <div className="min-w-0">
                  <p className="text-xs font-medium text-sky-200">
                    Phone Camera Vision Active
                  </p>
                  <p className="text-xs text-slate-400 truncate">
                    {assistantState === "standby"
                      ? "Tap mic or send a message so J.A.R.V.I.S. can see this frame."
                      : "Streaming live camera frames (1 FPS) to J.A.R.V.I.S."}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    startCamera(
                      cameraFacing === "environment" ? "user" : "environment"
                    )
                  }
                  aria-label="Switch front or rear camera"
                  className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg border border-slate-700 bg-slate-800/70 text-slate-200 hover:bg-slate-700 transition-colors cursor-pointer"
                >
                  <SwitchCamera className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={stopCamera}
                  aria-label="Turn off camera"
                  className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg border border-slate-700 bg-slate-800/70 text-slate-300 hover:text-white transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          {/* Center Dynamic Audio-Reactive Visualizer */}
          <div className="flex-1 flex flex-col items-center justify-center py-2">
            <JarvisCoreVisualizer
              state={assistantState}
              inputAnalyserRef={inputAnalyserRef}
              outputAnalyserRef={outputAnalyserRef}
              isOutputMuted={isOutputMuted}
              onMicToggle={handleMicToggle}
              onInterrupt={handleInterrupt}
            />

            {/* Quick Mobile Action Banner if an action card arrived while on Core tab */}
            {latestAction && (
              <div className="lg:hidden mt-3 w-full max-w-md flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-lg border border-cyan-400/40 bg-cyan-950/30">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-cyan-200 truncate">
                    {latestAction.title}
                  </p>
                  <p className="text-xs text-slate-400 truncate">
                    {latestAction.subtitle}
                  </p>
                </div>
                {latestAction.href && (
                  <a
                    href={latestAction.href}
                    target={
                      latestAction.kind === "maps" ||
                      latestAction.href.startsWith("http")
                        ? "_blank"
                        : undefined
                    }
                    rel={
                      latestAction.kind === "maps" ||
                      latestAction.href.startsWith("http")
                        ? "noopener noreferrer"
                        : undefined
                    }
                    className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-500 text-slate-950 text-xs font-semibold shrink-0"
                  >
                    <span>{latestAction.kind === "app" ? "Launch" : "Open"}</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>
            )}

            {timers.length > 0 && (
              <div className="lg:hidden mt-2 inline-flex items-center gap-2 text-xs text-amber-300">
                <Timer className="w-3.5 h-3.5" />
                <span>{timers[0].label} active</span>
              </div>
            )}

            {/* Live Utterance Caption */}
            <div className="mt-3 min-h-[2.75rem] max-w-lg w-full text-center px-2">
              {liveAssistantDraft.trim() ? (
                <p className="text-sm text-sky-200 leading-relaxed line-clamp-2">
                  {liveAssistantDraft}
                </p>
              ) : liveUserDraft.trim() ? (
                <p className="text-sm text-cyan-200/90 italic leading-relaxed line-clamp-2">
                  &ldquo;{liveUserDraft}&rdquo;
                </p>
              ) : (
                <p className="text-xs text-slate-500">
                  {wakeWordEnabled
                    ? "Hands-free wake word active. Say “Hey Jarvis” or tap the core."
                    : "Tap or hold the core 0.5s to speak, or enable “Hey Jarvis” wake word."}
                </p>
              )}
            </div>
          </div>

          {/* Bottom Acoustic Telemetry & Audio Output Strip */}
          <div className="pt-4 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-4 text-xs">
            <div className="flex flex-wrap items-center gap-4 text-slate-400">
              <div>
                <span className="text-slate-500 mr-1.5">Level</span>
                <span className="font-mono tabular-nums text-slate-200">
                  {inputDb} dBFS
                </span>
              </div>
              <span aria-hidden="true" className="text-slate-700">
                ·
              </span>
              <div>
                <span className="text-slate-500 mr-1.5">Session</span>
                <span className="font-mono tabular-nums text-slate-200">
                  {formatDuration(sessionSeconds)}
                </span>
              </div>
              <span aria-hidden="true" className="text-slate-700">
                ·
              </span>
              <div>
                <span className="text-slate-500 mr-1.5">Audio</span>
                <span className="font-mono tabular-nums text-slate-300">
                  16 / 24 kHz
                </span>
              </div>
              {batteryPercent !== null && (
                <>
                  <span aria-hidden="true" className="text-slate-700">
                    ·
                  </span>
                  <div>
                    <span className="text-slate-500 mr-1.5">Power</span>
                    <span className="font-mono tabular-nums text-amber-300">
                      {batteryPercent}%
                    </span>
                  </div>
                </>
              )}
            </div>

            <button
              type="button"
              onClick={() => setIsOutputMuted((m) => !m)}
              aria-pressed={isOutputMuted}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-800 bg-[#0F1726] text-slate-300 hover:text-slate-100 hover:border-slate-700 transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-400"
            >
              {isOutputMuted ? (
                <>
                  <VolumeX className="w-3.5 h-3.5 text-amber-400" />
                  <span>Unmute Speaker</span>
                </>
              ) : (
                <>
                  <Volume2 className="w-3.5 h-3.5 text-cyan-300" />
                  <span>Speaker On</span>
                </>
              )}
            </button>
          </div>
        </section>

        {/* Right Column: Desktop Switcher (Transcript vs Phone Control Deck) */}
        <div
          className={`lg:col-span-5 min-h-0 ${
            mobileTab === "transcript" || mobileTab === "phone"
              ? "flex"
              : "hidden lg:flex"
          } flex-col gap-3`}
        >
          {/* Desktop Panel Mode Tabs */}
          <div className="hidden lg:grid grid-cols-2 gap-1 p-1 rounded-lg bg-[#0B111C] border border-slate-800/80 shrink-0">
            <button
              type="button"
              onClick={() => setRightPanelTab("transcript")}
              className={`min-h-[38px] rounded-md text-xs font-medium transition-colors cursor-pointer ${
                rightPanelTab === "transcript"
                  ? "bg-cyan-500/15 text-cyan-200 border border-cyan-400/35"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              Transcript {phoneActions.length > 0 ? `(${phoneActions.length} Ready)` : ""}
            </button>
            <button
              type="button"
              onClick={() => setRightPanelTab("phone")}
              className={`min-h-[38px] rounded-md text-xs font-medium transition-colors cursor-pointer ${
                rightPanelTab === "phone"
                  ? "bg-cyan-500/15 text-cyan-200 border border-cyan-400/35"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              Phone Control {timers.length > 0 ? `(${timers.length} Active)` : ""}
            </button>
          </div>

          <div
            className={`flex-1 min-h-0 ${
              mobileTab === "transcript"
                ? "flex"
                : mobileTab === "phone"
                ? "hidden lg:flex"
                : "hidden lg:flex"
            } ${rightPanelTab === "transcript" ? "lg:flex" : "lg:hidden"} flex-col`}
          >
            <TranscriptPanel
              messages={messages}
              phoneActions={phoneActions}
              liveUserDraft={liveUserDraft}
              liveAssistantDraft={liveAssistantDraft}
              assistantState={assistantState}
              replayingId={replayingId}
              onSendCommand={handleSendCommand}
              onReplayMessage={handleReplayMessage}
              onDismissAction={(id) =>
                setPhoneActions((prev) => prev.filter((a) => a.id !== id))
              }
              onClearHistory={() => setMessages([])}
            />
          </div>

          <div
            className={`flex-1 min-h-0 ${
              mobileTab === "phone"
                ? "flex"
                : mobileTab === "transcript"
                ? "hidden lg:flex"
                : "hidden lg:flex"
            } ${rightPanelTab === "phone" ? "lg:flex" : "lg:hidden"} flex-col`}
          >
            <PhoneControlPanel
              cameraEnabled={cameraEnabled}
              flashlightEnabled={flashlightEnabled}
              notificationPermission={notificationPermission}
              latestCoords={latestCoords}
              timers={timers}
              shortcuts={shortcuts}
              hasPinLock={Boolean(pinCode)}
              weatherReport={weatherReport}
              weatherLoading={weatherLoading}
              onToggleCamera={() => handleToggleCamera(!cameraEnabled)}
              onToggleFlashlight={() => handleToggleFlashlight(!flashlightEnabled)}
              onRequestLocation={handleRequestLocation}
              onRequestNotifications={handleRequestNotifications}
              onTestVibrate={() => {
                const ok = triggerHaptic("double");
                if (!ok) {
                  setErrorBanner("Haptic vibration is not supported on this device/browser.");
                }
              }}
              onCancelTimer={(id) =>
                setTimers((prev) => prev.filter((t) => t.id !== id))
              }
              onAddShortcut={handleAddShortcut}
              onRemoveShortcut={handleRemoveShortcut}
              onSetPinLock={handleSetPinLock}
              onLockNow={handleLockNow}
              onFetchWeather={handleFetchWeather}
              onSpeakWeather={handleSpeakWeather}
            />
          </div>
        </div>
      </main>

      <PhoneConnectModal
        open={phoneModalOpen}
        onClose={() => setPhoneModalOpen(false)}
      />

      {/* Optional Phone Access PIN Lock Screen Overlay */}
      {pinCode && isLocked && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Unlock J.A.R.V.I.S."
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#06090F]/95 backdrop-blur-md p-6"
        >
          <div className="w-full max-w-xs bg-[#0B111C] border border-slate-800 rounded-2xl p-6 text-center space-y-5 shadow-2xl">
            <div className="mx-auto w-12 h-12 rounded-full bg-cyan-500/15 border border-cyan-400/40 flex items-center justify-center">
              <Lock className="w-5 h-5 text-cyan-300" />
            </div>
            <div>
              <h2 className="font-display text-lg font-semibold text-slate-100">
                J.A.R.V.I.S. Locked
              </h2>
              <p className="text-xs text-slate-400 mt-1">
                {pinError ? "Incorrect PIN. Try again." : "Enter your phone PIN to continue."}
              </p>
            </div>

            <div className="flex items-center justify-center gap-2.5 py-1">
              {Array.from({ length: pinCode.length }).map((_, idx) => (
                <span
                  key={idx}
                  className={`w-3 h-3 rounded-full border transition-colors ${
                    idx < pinInput.length
                      ? pinError
                        ? "bg-rose-400 border-rose-400"
                        : "bg-cyan-400 border-cyan-400"
                      : "border-slate-700 bg-slate-900"
                  }`}
                />
              ))}
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((digit) => (
                <button
                  key={digit}
                  type="button"
                  onClick={() => handlePinDigit(digit)}
                  className="min-h-[48px] rounded-xl border border-slate-800 bg-[#0F1726] text-base font-mono text-slate-100 hover:border-cyan-400/50 active:bg-cyan-950/40 cursor-pointer"
                >
                  {digit}
                </button>
              ))}
              <div />
              <button
                type="button"
                onClick={() => handlePinDigit("0")}
                className="min-h-[48px] rounded-xl border border-slate-800 bg-[#0F1726] text-base font-mono text-slate-100 hover:border-cyan-400/50 active:bg-cyan-950/40 cursor-pointer"
              >
                0
              </button>
              <button
                type="button"
                onClick={() => setPinInput((p) => p.slice(0, -1))}
                aria-label="Delete digit"
                className="min-h-[48px] rounded-xl border border-slate-800 bg-[#0F1726] flex items-center justify-center text-slate-300 hover:border-slate-700 cursor-pointer"
              >
                <Delete className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {!isOnline && (
        <div className="fixed bottom-4 left-4 z-50 flex items-center gap-2 rounded-lg bg-amber-500 px-3.5 py-2 text-xs font-semibold text-slate-950 shadow-lg">
          <WifiOff className="w-3.5 h-3.5" />
          <span>Offline Mode — Local voice, phone tools &amp; history active</span>
        </div>
      )}

      {isOnline && queuedPrompts.length > 0 && (
        <div className="fixed bottom-4 left-4 z-50 flex items-center gap-3 rounded-lg border border-cyan-400/50 bg-[#0B111C] px-3.5 py-2 text-xs text-slate-100 shadow-lg">
          <span>
            {queuedPrompts.length} offline{" "}
            {queuedPrompts.length === 1 ? "question" : "questions"} queued
          </span>
          <button
            type="button"
            onClick={() => {
              const next = queuedPrompts[0];
              setQueuedPrompts((prev) => prev.slice(1));
              if (next) handleSendCommand(next, "text");
            }}
            className="px-2.5 py-1 rounded bg-cyan-500 text-slate-950 font-semibold hover:bg-cyan-400 cursor-pointer"
          >
            Ask Now
          </button>
          <button
            type="button"
            onClick={() => setQueuedPrompts([])}
            aria-label="Clear queued prompts"
            className="text-slate-400 hover:text-white cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
