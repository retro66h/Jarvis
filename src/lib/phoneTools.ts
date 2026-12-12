import type {
  CustomPhoneShortcut,
  PhoneActionCard,
  WeatherReport,
} from "../types/jarvis";
import { attemptDirectLinkLaunch, resolveAppLaunch } from "./appLauncher";

export interface IncomingFunctionCall {
  id?: string;
  name?: string;
  args?: Record<string, unknown>;
}

export interface ExecutedToolResult {
  id?: string;
  name: string;
  response: Record<string, unknown>;
}

interface BatteryManagerLike {
  level: number;
  charging: boolean;
}

interface NavigatorWithDeviceApis extends Navigator {
  getBattery?: () => Promise<BatteryManagerLike>;
  connection?: {
    effectiveType?: string;
    downlink?: number;
  };
}

function makeActionId(): string {
  return `act-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

export function triggerHaptic(pattern: "short" | "double" | "alert"): boolean {
  if (typeof navigator === "undefined" || typeof navigator.vibrate !== "function") {
    return false;
  }
  if (pattern === "double") return navigator.vibrate([45, 55, 45]);
  if (pattern === "alert") return navigator.vibrate([120, 60, 120, 60, 180]);
  return navigator.vibrate(40);
}

export function getCurrentLocation(): Promise<Record<string, unknown>> {
  return new Promise((resolve) => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      resolve({
        available: false,
        error: "Geolocation is not supported in this browser.",
      });
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        resolve({
          available: true,
          latitude: Number(pos.coords.latitude.toFixed(6)),
          longitude: Number(pos.coords.longitude.toFixed(6)),
          accuracyMeters: Math.round(pos.coords.accuracy),
        });
      },
      (err) => {
        resolve({
          available: false,
          error: err.message || "Location permission was denied or unavailable.",
        });
      },
      { enableHighAccuracy: true, timeout: 7000, maximumAge: 60000 }
    );
  });
}

export async function readDeviceTelemetry(): Promise<Record<string, unknown>> {
  const nav = navigator as NavigatorWithDeviceApis;
  let battery: Record<string, unknown> = { supported: false };

  if (typeof nav.getBattery === "function") {
    try {
      const b = await nav.getBattery();
      battery = {
        supported: true,
        levelPercent: Math.round(b.level * 100),
        charging: b.charging,
      };
    } catch {
      battery = { supported: false };
    }
  }

  return {
    online: navigator.onLine,
    networkType: nav.connection?.effectiveType ?? "unavailable",
    battery,
    screenWidth: window.innerWidth,
    screenHeight: window.innerHeight,
    isMobileViewport: window.innerWidth < 768,
  };
}

export async function fetchWeatherReport(params: {
  city?: string;
  lat?: number;
  lon?: number;
}): Promise<{ ok: true; report: WeatherReport } | { ok: false; error: string }> {
  try {
    const qs = new URLSearchParams();
    if (params.city && params.city.trim()) {
      qs.set("city", params.city.trim());
    } else if (
      typeof params.lat === "number" &&
      typeof params.lon === "number"
    ) {
      qs.set("lat", String(params.lat));
      qs.set("lon", String(params.lon));
    } else {
      return { ok: false, error: "Provide a city name or GPS coordinates." };
    }

    const res = await fetch(`/api/weather?${qs.toString()}`);
    const data = (await res.json()) as WeatherReport & { error?: string };
    if (!res.ok || !data.current) {
      return {
        ok: false,
        error: data.error || "Unable to fetch live weather report.",
      };
    }
    return { ok: true, report: data };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Network error fetching weather.",
    };
  }
}

export interface ToolExecutionContext {
  shortcuts: CustomPhoneShortcut[];
  onAddActionCard: (card: PhoneActionCard) => void;
  onToggleCamera: (enabled: boolean, facingMode?: "environment" | "user") => Promise<boolean>;
  onToggleFlashlight: (enabled: boolean) => Promise<{ ok: boolean; error?: string }>;
  onStartTimer: (seconds: number, label: string) => void;
  onWeatherReport?: (report: WeatherReport) => void;
}

export async function executePhoneToolCalls(
  calls: IncomingFunctionCall[],
  ctx: ToolExecutionContext
): Promise<ExecutedToolResult[]> {
  const results: ExecutedToolResult[] = [];

  for (const call of calls) {
    const name = call.name || "";
    const args = call.args || {};

    if (name === "dial_phone_number") {
      const rawNumber = String(args.phoneNumber ?? "").trim();
      const contact = args.contactName ? String(args.contactName).trim() : "";
      const sanitized = rawNumber.replace(/[^+\d*#]/g, "");
      triggerHaptic("short");

      if (!sanitized) {
        results.push({
          id: call.id,
          name,
          response: { ok: false, error: "No valid phone number provided." },
        });
        continue;
      }

      const href = `tel:${sanitized}`;
      attemptDirectLinkLaunch(href);
      ctx.onAddActionCard({
        id: makeActionId(),
        kind: "call",
        title: contact ? `Call ${contact}` : `Call ${rawNumber}`,
        subtitle: rawNumber,
        href,
        createdAt: Date.now(),
      });

      results.push({
        id: call.id,
        name,
        response: {
          ok: true,
          actionCardCreated: true,
          phoneNumber: rawNumber,
          note: "One-tap Call button is ready on screen.",
        },
      });
    } else if (name === "compose_sms") {
      const rawNumber = String(args.phoneNumber ?? "").trim();
      const message = String(args.message ?? "").trim();
      const contact = args.contactName ? String(args.contactName).trim() : "";
      const sanitized = rawNumber.replace(/[^+\d]/g, "");
      triggerHaptic("short");

      const smsHref = `sms:${sanitized}?body=${encodeURIComponent(message)}`;
      attemptDirectLinkLaunch(smsHref);
      ctx.onAddActionCard({
        id: makeActionId(),
        kind: "sms",
        title: contact ? `Text ${contact}` : `Text ${rawNumber || "Contact"}`,
        subtitle: message,
        href: smsHref,
        copyText: message,
        createdAt: Date.now(),
      });

      results.push({
        id: call.id,
        name,
        response: {
          ok: true,
          actionCardCreated: true,
          note: "One-tap SMS button is ready on screen with your message pre-filled.",
        },
      });
    } else if (name === "compose_email") {
      const to = String(args.to ?? "").trim();
      const subject = String(args.subject ?? "").trim();
      const body = String(args.body ?? "").trim();
      const href = `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(
        subject
      )}&body=${encodeURIComponent(body)}`;

      attemptDirectLinkLaunch(href);
      ctx.onAddActionCard({
        id: makeActionId(),
        kind: "email",
        title: `Email ${to}`,
        subtitle: subject || body,
        href,
        createdAt: Date.now(),
      });

      results.push({
        id: call.id,
        name,
        response: {
          ok: true,
          actionCardCreated: true,
          note: "One-tap Email draft is ready on screen.",
        },
      });
    } else if (name === "open_maps_navigation") {
      const destination = String(args.destination ?? "").trim();
      const href = `https://maps.google.com/?q=${encodeURIComponent(destination)}`;
      triggerHaptic("short");
      attemptDirectLinkLaunch(href);

      ctx.onAddActionCard({
        id: makeActionId(),
        kind: "maps",
        title: `Directions to ${destination}`,
        subtitle: "Open in Maps app",
        href,
        createdAt: Date.now(),
      });

      results.push({
        id: call.id,
        name,
        response: {
          ok: true,
          destination,
          note: "Maps directions link is ready on screen.",
        },
      });
    } else if (name === "get_phone_location") {
      const location = await getCurrentLocation();
      results.push({ id: call.id, name, response: location });
    } else if (name === "get_device_telemetry") {
      const telemetry = await readDeviceTelemetry();
      results.push({ id: call.id, name, response: telemetry });
    } else if (name === "vibrate_phone") {
      const pattern =
        args.pattern === "double" || args.pattern === "alert" ? args.pattern : "short";
      const triggered = triggerHaptic(pattern);
      results.push({
        id: call.id,
        name,
        response: {
          supported: triggered,
          pattern,
          note: triggered
            ? "Vibration triggered."
            : "Vibration API is not supported on this device/browser.",
        },
      });
    } else if (name === "share_text") {
      const title = String(args.title ?? "From J.A.R.V.I.S.");
      const text = String(args.text ?? "");
      let sharedNatively = false;

      if (typeof navigator.share === "function") {
        try {
          await navigator.share({ title, text });
          sharedNatively = true;
        } catch {
          sharedNatively = false;
        }
      }

      if (!sharedNatively) {
        try {
          await navigator.clipboard?.writeText(text);
        } catch {
          // Ignore clipboard denial
        }
        ctx.onAddActionCard({
          id: makeActionId(),
          kind: "share",
          title,
          subtitle: text,
          copyText: text,
          createdAt: Date.now(),
        });
      }

      results.push({
        id: call.id,
        name,
        response: { ok: true, sharedNatively },
      });
    } else if (name === "toggle_camera") {
      const enabled = Boolean(args.enabled);
      const facing =
        args.facingMode === "user" || args.facingMode === "environment"
          ? args.facingMode
          : "environment";
      const ok = await ctx.onToggleCamera(enabled, facing);
      results.push({
        id: call.id,
        name,
        response: {
          ok,
          cameraEnabled: enabled ? ok : false,
          facingMode: facing,
        },
      });
    } else if (name === "launch_phone_app") {
      const appName = String(args.appName ?? "").trim();
      const query = args.query ? String(args.query).trim() : undefined;
      const customUrl = args.customUrl ? String(args.customUrl).trim() : undefined;

      // Check if user saved a custom shortcut matching this app name first
      const savedShortcut = ctx.shortcuts.find(
        (s) => s.name.toLowerCase() === appName.toLowerCase()
      );
      if (savedShortcut) {
        triggerHaptic("short");
        attemptDirectLinkLaunch(savedShortcut.uri);
        ctx.onAddActionCard({
          id: makeActionId(),
          kind: "shortcut",
          title: `Run ${savedShortcut.name}`,
          subtitle: savedShortcut.uri,
          href: savedShortcut.uri,
          createdAt: Date.now(),
        });
        results.push({
          id: call.id,
          name,
          response: {
            ok: true,
            appName: savedShortcut.name,
            href: savedShortcut.uri,
            note: `Triggered saved phone shortcut "${savedShortcut.name}".`,
          },
        });
        continue;
      }

      const resolved = resolveAppLaunch(appName, query, customUrl);
      triggerHaptic("short");
      const launchedImmediately = attemptDirectLinkLaunch(resolved.href);

      ctx.onAddActionCard({
        id: makeActionId(),
        kind: "app",
        title: `Open ${resolved.displayName}`,
        subtitle: query ? `Search: ${query}` : resolved.href,
        href: resolved.href,
        secondaryHref: resolved.nativeScheme,
        secondaryLabel: resolved.nativeScheme ? "App URI" : undefined,
        createdAt: Date.now(),
      });

      results.push({
        id: call.id,
        name,
        response: {
          ok: true,
          foundInCatalog: resolved.found,
          appName: resolved.displayName,
          href: resolved.href,
          launchedImmediately,
          note: `${resolved.note} A one-tap launch card is also displayed on screen.`,
        },
      });
    } else if (name === "toggle_flashlight") {
      const enabled = Boolean(args.enabled);
      const res = await ctx.onToggleFlashlight(enabled);
      results.push({
        id: call.id,
        name,
        response: {
          ok: res.ok,
          flashlightEnabled: enabled && res.ok,
          error: res.error,
        },
      });
    } else if (name === "set_phone_timer") {
      const rawSeconds = Number(args.seconds ?? 60);
      const seconds = Math.max(1, Math.min(86400, Math.round(rawSeconds || 60)));
      const label = args.label ? String(args.label).trim() : "Timer";
      triggerHaptic("short");
      ctx.onStartTimer(seconds, label);
      results.push({
        id: call.id,
        name,
        response: {
          ok: true,
          seconds,
          label,
          note: `Countdown timer "${label}" set for ${seconds} seconds.`,
        },
      });
    } else if (name === "copy_to_clipboard") {
      const text = String(args.text ?? "");
      try {
        await navigator.clipboard.writeText(text);
        triggerHaptic("short");
        results.push({ id: call.id, name, response: { ok: true } });
      } catch (err) {
        results.push({
          id: call.id,
          name,
          response: {
            ok: false,
            error: err instanceof Error ? err.message : "Clipboard write permission denied.",
          },
        });
      }
    } else if (name === "read_clipboard") {
      try {
        const text = await navigator.clipboard.readText();
        results.push({
          id: call.id,
          name,
          response: { ok: true, text },
        });
      } catch (err) {
        results.push({
          id: call.id,
          name,
          response: {
            ok: false,
            error: err instanceof Error ? err.message : "Clipboard read permission denied.",
          },
        });
      }
    } else if (name === "run_phone_shortcut") {
      const target = String(args.shortcutName ?? "").trim();
      const saved = ctx.shortcuts.find(
        (s) =>
          s.name.toLowerCase() === target.toLowerCase() ||
          s.name.toLowerCase().includes(target.toLowerCase())
      );
      const uri =
        saved?.uri ||
        `shortcuts://run-shortcut?name=${encodeURIComponent(target)}`;
      const title = saved?.name || target;
      triggerHaptic("short");
      attemptDirectLinkLaunch(uri);

      ctx.onAddActionCard({
        id: makeActionId(),
        kind: "shortcut",
        title: `Run ${title}`,
        subtitle: uri,
        href: uri,
        createdAt: Date.now(),
      });

      results.push({
        id: call.id,
        name,
        response: {
          ok: true,
          shortcutName: title,
          uri,
          usedSavedShortcut: Boolean(saved),
          note: saved
            ? `Triggered saved shortcut "${title}".`
            : `Prepared Apple Shortcut URI for "${title}".`,
        },
      });
    } else if (name === "get_weather_report") {
      const city = args.city ? String(args.city).trim() : "";
      let weatherResult:
        | { ok: true; report: WeatherReport }
        | { ok: false; error: string };

      if (city) {
        weatherResult = await fetchWeatherReport({ city });
      } else {
        const gps = await getCurrentLocation();
        if (
          gps.available === true &&
          typeof gps.latitude === "number" &&
          typeof gps.longitude === "number"
        ) {
          weatherResult = await fetchWeatherReport({
            lat: gps.latitude,
            lon: gps.longitude,
          });
        } else {
          weatherResult = {
            ok: false,
            error:
              typeof gps.error === "string"
                ? `${gps.error} Ask me for a specific city name instead.`
                : "Phone GPS is unavailable. Ask me for a specific city name.",
          };
        }
      }

      if (weatherResult.ok) {
        triggerHaptic("short");
        ctx.onWeatherReport?.(weatherResult.report);
        results.push({
          id: call.id,
          name,
          response: {
            ok: true,
            location: weatherResult.report.locationLabel,
            current: weatherResult.report.current,
            today: weatherResult.report.daily[0],
            nextDays: weatherResult.report.daily.slice(1, 4),
          },
        });
      } else {
        results.push({
          id: call.id,
          name,
          response: { ok: false, error: weatherResult.error },
        });
      }
    } else {
      results.push({
        id: call.id,
        name,
        response: { ok: false, error: `Unknown tool: ${name}` },
      });
    }
  }

  return results;
}
