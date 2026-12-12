export type AssistantState =
  | "standby"
  | "connecting"
  | "listening"
  | "thinking"
  | "speaking";

export type VoiceProfileId = "Charon" | "Fenrir" | "Puck" | "Zephyr" | "Kore";

export interface VoiceProfile {
  id: VoiceProfileId;
  label: string;
  tone: string;
}

export const VOICE_PROFILES: VoiceProfile[] = [
  { id: "Charon", label: "Charon", tone: "Calm & Articulated" },
  { id: "Fenrir", label: "Fenrir", tone: "Deep & Resonant" },
  { id: "Zephyr", label: "Zephyr", tone: "Crisp & Balanced" },
  { id: "Puck", label: "Puck", tone: "Lively & Expressive" },
  { id: "Kore", label: "Kore", tone: "Clear & Poised" },
];

export interface TranscriptMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  timestamp: number;
  source: "voice" | "text";
}

export type PhoneActionKind =
  | "call"
  | "sms"
  | "email"
  | "maps"
  | "share"
  | "app"
  | "shortcut";

export interface PhoneActionCard {
  id: string;
  kind: PhoneActionKind;
  title: string;
  subtitle: string;
  href?: string;
  secondaryHref?: string;
  secondaryLabel?: string;
  copyText?: string;
  createdAt: number;
}

export interface CustomPhoneShortcut {
  id: string;
  name: string;
  uri: string;
  createdAt: number;
}

export interface ActiveTimer {
  id: string;
  label: string;
  durationSeconds: number;
  endsAt: number;
}

export interface WeatherDayForecast {
  date: string;
  condition: string;
  weatherCode: number;
  tempMaxC: number;
  tempMinC: number;
  precipChance: number;
}

export interface WeatherReport {
  locationLabel: string;
  latitude: number;
  longitude: number;
  timezone: string;
  fetchedAt: number;
  current: {
    temperatureC: number;
    feelsLikeC: number;
    humidity: number;
    windKmh: number;
    precipitationMm: number;
    weatherCode: number;
    condition: string;
    isDay: boolean;
  };
  daily: WeatherDayForecast[];
}

