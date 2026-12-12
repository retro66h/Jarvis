import React, { useEffect, useState } from "react";
import {
  Flashlight,
  Camera,
  MapPin,
  Bell,
  Plus,
  Trash2,
  ExternalLink,
  Timer,
  X,
  Lock,
  Unlock,
  Vibrate,
  Power,
  Copy,
  Check,
  Sun,
  Cloud,
  CloudRain,
  CloudSnow,
  CloudLightning,
  CloudFog,
  Wind,
  Droplets,
  Volume2,
  Loader2,
  LocateFixed,
  HardDriveDownload,
} from "lucide-react";
import type {
  ActiveTimer,
  CustomPhoneShortcut,
  WeatherReport,
} from "../types/jarvis";

interface PhoneControlPanelProps {
  cameraEnabled: boolean;
  flashlightEnabled: boolean;
  notificationPermission: NotificationPermission | "unsupported";
  latestCoords: { lat: number; lng: number } | null;
  timers: ActiveTimer[];
  shortcuts: CustomPhoneShortcut[];
  hasPinLock: boolean;
  weatherReport: WeatherReport | null;
  weatherLoading: boolean;
  onToggleCamera: () => void;
  onToggleFlashlight: () => void;
  onRequestLocation: () => void;
  onRequestNotifications: () => void;
  onTestVibrate: () => void;
  onCancelTimer: (id: string) => void;
  onAddShortcut: (name: string, uri: string) => void;
  onRemoveShortcut: (id: string) => void;
  onSetPinLock: (pin: string | null) => void;
  onLockNow: () => void;
  onFetchWeather: (city?: string) => void;
  onSpeakWeather: () => void;
}

function formatRemaining(endsAt: number, now: number): string {
  const secs = Math.max(0, Math.ceil((endsAt - now) / 1000));
  const mins = Math.floor(secs / 60);
  const rem = secs % 60;
  return `${String(mins).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
}

function WeatherConditionIcon({
  code,
  className = "w-5 h-5",
}: {
  code: number;
  className?: string;
}) {
  if (code >= 95) return <CloudLightning className={`${className} text-amber-300`} />;
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) {
    return <CloudRain className={`${className} text-sky-300`} />;
  }
  if ((code >= 71 && code <= 77) || (code >= 85 && code <= 86)) {
    return <CloudSnow className={`${className} text-cyan-200`} />;
  }
  if (code === 45 || code === 48) {
    return <CloudFog className={`${className} text-slate-300`} />;
  }
  if (code === 0 || code === 1) {
    return <Sun className={`${className} text-amber-300`} />;
  }
  return <Cloud className={`${className} text-cyan-300`} />;
}

function formatShortDay(dateStr: string, index: number): string {
  if (index === 0) return "Today";
  const d = new Date(`${dateStr}T12:00:00`);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString([], { weekday: "short" });
}

function formatTemp(celsius: number, unit: "C" | "F"): string {
  if (unit === "F") {
    return `${Math.round((celsius * 9) / 5 + 32)}°F`;
  }
  return `${Math.round(celsius)}°C`;
}

export const PhoneControlPanel: React.FC<PhoneControlPanelProps> = ({
  cameraEnabled,
  flashlightEnabled,
  notificationPermission,
  latestCoords,
  timers,
  shortcuts,
  hasPinLock,
  weatherReport,
  weatherLoading,
  onToggleCamera,
  onToggleFlashlight,
  onRequestLocation,
  onRequestNotifications,
  onTestVibrate,
  onCancelTimer,
  onAddShortcut,
  onRemoveShortcut,
  onSetPinLock,
  onLockNow,
  onFetchWeather,
  onSpeakWeather,
}) => {
  const [shortcutName, setShortcutName] = useState("");
  const [shortcutUri, setShortcutUri] = useState("");
  const [pinDraft, setPinDraft] = useState("");
  const [cityQuery, setCityQuery] = useState("");
  const [tempUnit, setTempUnit] = useState<"C" | "F">("C");
  const [copiedAutoUrl, setCopiedAutoUrl] = useState(false);
  const [offlineState, setOfflineState] = useState<
    "checking" | "ready" | "pending" | "unsupported"
  >("checking");
  const [syncingCache, setSyncingCache] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) {
      setOfflineState("unsupported");
      return;
    }
    let mounted = true;
    const checkSw = async () => {
      try {
        const reg = await navigator.serviceWorker.getRegistration();
        if (!mounted) return;
        if (reg?.active || navigator.serviceWorker.controller) {
          setOfflineState("ready");
        } else {
          setOfflineState("pending");
        }
      } catch {
        if (mounted) setOfflineState("pending");
      }
    };
    checkSw();
    navigator.serviceWorker.ready
      .then(() => {
        if (mounted) setOfflineState("ready");
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, []);

  const handleSyncOfflineCache = async () => {
    setSyncingCache(true);
    try {
      await Promise.allSettled([
        fetch("/", { cache: "reload" }),
        fetch("/manifest.webmanifest"),
        fetch("/icon.svg"),
        fetch("/pwa-192x192.png"),
        fetch("/pwa-512x512.png"),
      ]);
      if ("serviceWorker" in navigator) {
        const reg = await navigator.serviceWorker.getRegistration();
        if (reg?.active || navigator.serviceWorker.controller) {
          setOfflineState("ready");
        }
      }
    } finally {
      setSyncingCache(false);
    }
  };

  const autoListenUrl =
    typeof window !== "undefined"
      ? `${window.location.origin}/?autostart=voice`
      : "/?autostart=voice";

  const handleCopyAutoListenUrl = async () => {
    try {
      await navigator.clipboard.writeText(autoListenUrl);
      setCopiedAutoUrl(true);
      window.setTimeout(() => setCopiedAutoUrl(false), 1800);
    } catch {
      // Ignore clipboard denial
    }
  };

  useEffect(() => {
    if (timers.length === 0) return;
    const id = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [timers.length]);

  const handleShortcutSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const name = shortcutName.trim();
    const uri = shortcutUri.trim();
    if (!name || !uri) return;
    onAddShortcut(name, uri);
    setShortcutName("");
    setShortcutUri("");
  };

  const fillAppleShortcut = () => {
    const clean = shortcutName.trim() || "My Shortcut";
    setShortcutUri(`shortcuts://run-shortcut?name=${encodeURIComponent(clean)}`);
  };

  const handleSavePin = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = pinDraft.replace(/\D/g, "").slice(0, 6);
    if (cleaned.length < 4) return;
    onSetPinLock(cleaned);
    setPinDraft("");
  };

  return (
    <section
      aria-label="Phone hardware controls and shortcuts"
      className="flex flex-col h-full min-h-[420px] bg-[#0B111C]/90 border border-slate-800/90 rounded-xl overflow-hidden"
    >
      <div className="px-5 py-3.5 border-b border-slate-800/80 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <h2 className="font-display text-sm font-semibold tracking-wide text-slate-100">
            Phone Control Deck
          </h2>
          <span aria-hidden="true" className="text-slate-600 text-xs">
            ·
          </span>
          <span className="text-xs text-slate-400">Hardware &amp; Shortcuts</span>
        </div>
        {hasPinLock && (
          <button
            type="button"
            onClick={onLockNow}
            className="inline-flex items-center gap-1.5 text-xs text-amber-300 hover:text-amber-200 cursor-pointer"
          >
            <Lock className="w-3.5 h-3.5" />
            <span>Lock Phone</span>
          </button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto hud-scroll p-4 sm:p-5 space-y-6">
        {/* Live Weather Report Card */}
        <div className="space-y-3 p-3.5 rounded-xl border border-cyan-500/25 bg-[#080E18]">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-semibold text-slate-100">
                Weather Report
              </h3>
              <p className="text-[11px] text-slate-400 truncate">
                {weatherReport
                  ? `${weatherReport.locationLabel} · Updated ${new Date(
                      weatherReport.fetchedAt
                    ).toLocaleTimeString([], {
                      hour: "numeric",
                      minute: "2-digit",
                    })}`
                  : "Live GPS or city forecast"}
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setTempUnit((u) => (u === "C" ? "F" : "C"))}
                className="min-h-[34px] px-2 rounded-md border border-slate-800 bg-[#0F1726] text-[11px] font-mono text-slate-300 hover:text-white cursor-pointer"
              >
                °{tempUnit}
              </button>
              <button
                type="button"
                onClick={() => onFetchWeather()}
                disabled={weatherLoading}
                title="Check weather at my GPS location"
                className="min-h-[34px] inline-flex items-center gap-1 px-2.5 rounded-md border border-cyan-400/35 bg-cyan-500/10 text-[11px] font-medium text-cyan-200 hover:bg-cyan-500/20 disabled:opacity-50 cursor-pointer"
              >
                {weatherLoading ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <LocateFixed className="w-3 h-3" />
                )}
                <span>GPS</span>
              </button>
            </div>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!cityQuery.trim()) return;
              onFetchWeather(cityQuery.trim());
            }}
            className="flex gap-2"
          >
            <input
              type="text"
              value={cityQuery}
              onChange={(e) => setCityQuery(e.target.value)}
              placeholder="City (e.g. Manila, Tokyo, Malibu)"
              className="flex-1 min-w-0 min-h-[38px] bg-[#0F1726] border border-slate-800 rounded-lg px-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400/60"
            />
            <button
              type="submit"
              disabled={!cityQuery.trim() || weatherLoading}
              className="min-h-[38px] px-3 rounded-lg bg-cyan-500 text-slate-950 text-xs font-semibold hover:bg-cyan-400 disabled:opacity-40 whitespace-nowrap cursor-pointer"
            >
              Check
            </button>
          </form>

          {weatherReport && (
            <div className="space-y-3 pt-1">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-cyan-500/10 border border-cyan-400/25 flex items-center justify-center shrink-0">
                    <WeatherConditionIcon
                      code={weatherReport.current.weatherCode}
                      className="w-5 h-5"
                    />
                  </div>
                  <div>
                    <div className="flex items-baseline gap-2">
                      <span className="font-display text-2xl font-bold tabular-nums text-slate-100">
                        {formatTemp(weatherReport.current.temperatureC, tempUnit)}
                      </span>
                      <span className="text-xs text-cyan-200">
                        {weatherReport.current.condition}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2.5 text-[11px] text-slate-400">
                      <span>
                        Feels {formatTemp(weatherReport.current.feelsLikeC, tempUnit)}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-1">
                        <Droplets className="w-3 h-3 text-sky-300" />
                        {weatherReport.current.humidity}%
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-1">
                        <Wind className="w-3 h-3 text-cyan-300" />
                        {weatherReport.current.windKmh} km/h
                      </span>
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={onSpeakWeather}
                  aria-label="Have J.A.R.V.I.S. read weather report aloud"
                  className="min-h-[36px] inline-flex items-center gap-1.5 px-2.5 rounded-lg border border-slate-700 bg-[#0F1726] text-[11px] font-medium text-slate-200 hover:border-cyan-400/40 cursor-pointer shrink-0"
                >
                  <Volume2 className="w-3.5 h-3.5 text-cyan-300" />
                  <span>Briefing</span>
                </button>
              </div>

              {weatherReport.daily.length > 0 && (
                <div className="grid grid-cols-5 gap-1.5 pt-2 border-t border-slate-800/70">
                  {weatherReport.daily.slice(0, 5).map((day, idx) => (
                    <div
                      key={day.date}
                      className="flex flex-col items-center gap-1 p-1.5 rounded-lg bg-[#0F1726]/70 border border-slate-800/70 text-center"
                    >
                      <span className="text-[10px] text-slate-400 font-medium">
                        {formatShortDay(day.date, idx)}
                      </span>
                      <WeatherConditionIcon
                        code={day.weatherCode}
                        className="w-3.5 h-3.5"
                      />
                      <span className="text-[11px] font-mono tabular-nums text-slate-200">
                        {formatTemp(day.tempMaxC, tempUnit).replace(/[CF]/, "")}
                      </span>
                      <span className="text-[10px] font-mono tabular-nums text-slate-500">
                        {formatTemp(day.tempMinC, tempUnit).replace(/[CF]/, "")}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Hardware Toggles Grid */}
        <div className="space-y-2.5">
          <h3 className="text-xs font-medium text-slate-400">
            Direct Device Hardware
          </h3>
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={onToggleFlashlight}
              aria-pressed={flashlightEnabled}
              className={`min-h-[48px] flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                flashlightEnabled
                  ? "bg-amber-500/15 border-amber-400/50 text-amber-200"
                  : "bg-[#0F1726]/80 border-slate-800 text-slate-200 hover:border-slate-700"
              }`}
            >
              <Flashlight
                className={`w-4 h-4 shrink-0 ${
                  flashlightEnabled ? "text-amber-300" : "text-slate-400"
                }`}
              />
              <div className="min-w-0">
                <div className="text-xs font-medium truncate">Flashlight</div>
                <div className="text-[11px] text-slate-400">
                  {flashlightEnabled ? "Torch On" : "Torch Off"}
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={onToggleCamera}
              aria-pressed={cameraEnabled}
              className={`min-h-[48px] flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                cameraEnabled
                  ? "bg-sky-500/15 border-sky-400/50 text-sky-200"
                  : "bg-[#0F1726]/80 border-slate-800 text-slate-200 hover:border-slate-700"
              }`}
            >
              <Camera
                className={`w-4 h-4 shrink-0 ${
                  cameraEnabled ? "text-sky-300" : "text-slate-400"
                }`}
              />
              <div className="min-w-0">
                <div className="text-xs font-medium truncate">Camera Vision</div>
                <div className="text-[11px] text-slate-400">
                  {cameraEnabled ? "Streaming" : "Standby"}
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={onRequestLocation}
              className="min-h-[48px] flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl border border-slate-800 bg-[#0F1726]/80 text-slate-200 hover:border-cyan-400/40 text-left transition-colors cursor-pointer"
            >
              <MapPin className="w-4 h-4 text-cyan-300 shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-medium truncate">GPS Location</div>
                <div className="text-[11px] font-mono tabular-nums text-slate-400 truncate">
                  {latestCoords
                    ? `${latestCoords.lat.toFixed(3)}, ${latestCoords.lng.toFixed(3)}`
                    : "Tap to read"}
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={onRequestNotifications}
              className="min-h-[48px] flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl border border-slate-800 bg-[#0F1726]/80 text-slate-200 hover:border-cyan-400/40 text-left transition-colors cursor-pointer"
            >
              <Bell
                className={`w-4 h-4 shrink-0 ${
                  notificationPermission === "granted"
                    ? "text-cyan-300"
                    : "text-slate-400"
                }`}
              />
              <div className="min-w-0">
                <div className="text-xs font-medium truncate">Alerts</div>
                <div className="text-[11px] text-slate-400 truncate">
                  {notificationPermission === "granted"
                    ? "Enabled"
                    : notificationPermission === "unsupported"
                    ? "Unavailable"
                    : "Tap to allow"}
                </div>
              </div>
            </button>
          </div>

          <button
            type="button"
            onClick={onTestVibrate}
            className="w-full min-h-[42px] flex items-center justify-center gap-2 px-3 py-2 rounded-lg border border-slate-800 bg-[#0F1726]/60 text-xs text-slate-300 hover:border-slate-700 hover:text-slate-100 transition-colors cursor-pointer"
          >
            <Vibrate className="w-3.5 h-3.5 text-cyan-300" />
            <span>Test Haptic Pulse</span>
          </button>
        </div>

        {/* Active Voice Timers */}
        {timers.length > 0 && (
          <div className="space-y-2.5 pt-2 border-t border-slate-800/70">
            <h3 className="text-xs font-medium text-slate-400">Active Timers</h3>
            <div className="space-y-2">
              {timers.map((t) => (
                <div
                  key={t.id}
                  className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg border border-amber-500/35 bg-amber-950/15"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Timer className="w-4 h-4 text-amber-300 shrink-0" />
                    <span className="text-xs font-medium text-slate-200 truncate">
                      {t.label}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="font-mono tabular-nums text-sm font-semibold text-amber-300">
                      {formatRemaining(t.endsAt, now)}
                    </span>
                    <button
                      type="button"
                      onClick={() => onCancelTimer(t.id)}
                      aria-label="Cancel timer"
                      className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-md text-slate-400 hover:text-white cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Custom Phone Shortcuts (iOS Shortcuts / Deep Links) */}
        <div className="space-y-3 pt-2 border-t border-slate-800/70">
          <div>
            <h3 className="text-xs font-medium text-slate-200">
              Custom Phone Shortcuts
            </h3>
            <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">
              Save any Apple Shortcut (<span className="font-mono">shortcuts://</span>) or Android app link so J.A.R.V.I.S. can run it when you ask by voice.
            </p>
          </div>

          <form onSubmit={handleShortcutSubmit} className="space-y-2">
            <div className="flex gap-2">
              <input
                type="text"
                value={shortcutName}
                onChange={(e) => setShortcutName(e.target.value)}
                placeholder="Shortcut name (e.g. Bedtime)"
                className="flex-1 min-w-0 min-h-[40px] bg-[#0F1726] border border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400/60"
              />
              <button
                type="button"
                onClick={fillAppleShortcut}
                className="min-h-[40px] px-2.5 rounded-lg border border-slate-800 bg-[#0F1726] text-[11px] text-cyan-300 hover:border-cyan-400/40 whitespace-nowrap shrink-0 cursor-pointer"
              >
                iOS Shortcut
              </button>
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={shortcutUri}
                onChange={(e) => setShortcutUri(e.target.value)}
                placeholder="URI or URL (e.g. shortcuts://run-shortcut?name=Bedtime)"
                className="flex-1 min-w-0 min-h-[40px] bg-[#0F1726] border border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400/60"
              />
              <button
                type="submit"
                disabled={!shortcutName.trim() || !shortcutUri.trim()}
                className="min-h-[40px] inline-flex items-center gap-1 px-3 rounded-lg bg-cyan-500 text-slate-950 text-xs font-semibold hover:bg-cyan-400 disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add</span>
              </button>
            </div>
          </form>

          {shortcuts.length > 0 && (
            <div className="space-y-1.5">
              {shortcuts.map((s) => (
                <div
                  key={s.id}
                  className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-slate-800 bg-[#0F1726]/60"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-slate-200 truncate">
                      {s.name}
                    </p>
                    <p className="text-[11px] font-mono text-slate-500 truncate">
                      {s.uri}
                    </p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <a
                      href={s.uri}
                      target={s.uri.startsWith("http") ? "_blank" : undefined}
                      rel={
                        s.uri.startsWith("http") ? "noopener noreferrer" : undefined
                      }
                      className="min-h-[36px] inline-flex items-center gap-1 px-2.5 rounded-md bg-cyan-500/15 border border-cyan-400/35 text-cyan-200 text-xs hover:bg-cyan-500/25"
                    >
                      <span>Run</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                    <button
                      type="button"
                      onClick={() => onRemoveShortcut(s.id)}
                      aria-label={`Remove ${s.name}`}
                      className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-md text-slate-500 hover:text-rose-300 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Power / Side Button 0.5s Voice Trigger Setup */}
        <div className="space-y-2.5 pt-2 border-t border-slate-800/70">
          <div className="flex items-center gap-2">
            <Power className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
            <h3 className="text-xs font-medium text-slate-200">
              Power Button 0.5s Voice Launch
            </h3>
          </div>
          <p className="text-xs text-slate-400 leading-relaxed">
            Phones reserve the physical Power button at the OS level, so bind it once to launch J.A.R.V.I.S. straight into voice listening:
          </p>
          <div className="p-3 rounded-lg border border-slate-800 bg-[#0F1726]/70 space-y-2 text-[11px] text-slate-300 leading-relaxed">
            <p>
              <strong className="text-slate-100">Android:</strong> Install J.A.R.V.I.S. to your home screen, then in{" "}
              <span className="text-cyan-300">Settings → Side / Power button</span> (or{" "}
              <span className="text-cyan-300">Modes &amp; Routines</span>) assign press-and-hold or double-press to open{" "}
              <strong className="text-slate-100">JARVIS</strong> or the Auto-Listen link below.
            </p>
            <p>
              <strong className="text-slate-100">iPhone:</strong> In <span className="text-cyan-300">Shortcuts</span>, add an{" "}
              <span className="font-mono text-slate-200">Open URLs</span> action with the link below, then bind it to your{" "}
              <span className="text-cyan-300">Action Button</span>, <span className="text-cyan-300">Back Tap</span>, or Siri.
            </p>
            <div className="flex items-center gap-2 pt-1">
              <input
                type="text"
                readOnly
                value={autoListenUrl}
                aria-label="Auto-listen launch URL"
                className="flex-1 min-w-0 min-h-[36px] bg-[#080D16] border border-slate-800 rounded-md px-2.5 py-1 text-[11px] font-mono text-cyan-200"
              />
              <button
                type="button"
                onClick={handleCopyAutoListenUrl}
                className="min-h-[36px] inline-flex items-center gap-1.5 px-2.5 rounded-md border border-slate-700 bg-slate-800 text-[11px] font-medium text-slate-100 hover:bg-slate-700 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {copiedAutoUrl ? (
                  <>
                    <Check className="w-3 h-3 text-cyan-300" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3 h-3 text-slate-300" />
                    <span>Copy Link</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>

        {/* Offline App Cache Readiness */}
        <div className="space-y-2.5 pt-2 border-t border-slate-800/70">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <HardDriveDownload className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
              <h3 className="text-xs font-medium text-slate-200">
                Offline App Access
              </h3>
            </div>
            <span className="text-[11px] font-mono text-slate-400">
              {offlineState === "ready"
                ? "Cached & Ready"
                : offlineState === "unsupported"
                ? "Not supported"
                : offlineState === "pending"
                ? "Registering..."
                : "Checking..."}
            </span>
          </div>
          <p className="text-xs text-slate-400 leading-relaxed">
            Install J.A.R.V.I.S. to your Home Screen and keep the offline app cache synced so it opens and runs phone tools, timers, and saved history even with zero signal.
          </p>
          <button
            type="button"
            onClick={handleSyncOfflineCache}
            disabled={syncingCache || offlineState === "unsupported"}
            className="w-full min-h-[40px] inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg border border-slate-800 bg-[#0F1726] text-xs font-medium text-slate-200 hover:border-cyan-400/40 disabled:opacity-40 cursor-pointer"
          >
            {syncingCache ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-300" />
            ) : (
              <HardDriveDownload className="w-3.5 h-3.5 text-cyan-300" />
            )}
            <span>{syncingCache ? "Syncing Offline Cache..." : "Sync Offline Cache"}</span>
          </button>
        </div>

        {/* Phone Access PIN Lock */}
        <div className="space-y-2.5 pt-2 border-t border-slate-800/70">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-medium text-slate-200">
              Phone Access PIN
            </h3>
            {hasPinLock && (
              <button
                type="button"
                onClick={() => onSetPinLock(null)}
                className="inline-flex items-center gap-1 text-xs text-rose-300 hover:text-rose-200 cursor-pointer"
              >
                <Unlock className="w-3 h-3" />
                <span>Disable PIN</span>
              </button>
            )}
          </div>
          <p className="text-xs text-slate-400 leading-relaxed">
            {hasPinLock
              ? "PIN lock is active on this phone. Tap Lock Phone above anytime to require your PIN."
              : "Set a 4–6 digit PIN to keep J.A.R.V.I.S. locked exclusively for you on this device."}
          </p>
          {!hasPinLock && (
            <form onSubmit={handleSavePin} className="flex gap-2">
              <input
                type="password"
                inputMode="numeric"
                maxLength={6}
                value={pinDraft}
                onChange={(e) => setPinDraft(e.target.value.replace(/\D/g, ""))}
                placeholder="4-6 digit PIN"
                className="flex-1 min-w-0 min-h-[40px] bg-[#0F1726] border border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400/60"
              />
              <button
                type="submit"
                disabled={pinDraft.length < 4}
                className="min-h-[40px] px-3.5 rounded-lg border border-slate-700 bg-slate-800 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-40 whitespace-nowrap cursor-pointer"
              >
                Set PIN
              </button>
            </form>
          )}
        </div>
      </div>
    </section>
  );
};
