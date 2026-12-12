export interface ResolvedAppLaunch {
  found: boolean;
  displayName: string;
  href: string;
  nativeScheme?: string;
  note: string;
}

interface AppEntry {
  displayName: string;
  aliases: string[];
  baseUrl: string;
  searchUrl?: (q: string) => string;
  nativeScheme?: string;
}

const APP_CATALOG: AppEntry[] = [
  {
    displayName: "YouTube",
    aliases: ["youtube", "yt"],
    baseUrl: "https://www.youtube.com/",
    searchUrl: (q) => `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`,
    nativeScheme: "youtube://",
  },
  {
    displayName: "Spotify",
    aliases: ["spotify"],
    baseUrl: "https://open.spotify.com/",
    searchUrl: (q) => `https://open.spotify.com/search/${encodeURIComponent(q)}`,
    nativeScheme: "spotify://",
  },
  {
    displayName: "Apple Music",
    aliases: ["apple music", "music"],
    baseUrl: "https://music.apple.com/",
    searchUrl: (q) => `https://music.apple.com/search?term=${encodeURIComponent(q)}`,
    nativeScheme: "music://",
  },
  {
    displayName: "WhatsApp",
    aliases: ["whatsapp", "whats app"],
    baseUrl: "https://wa.me/",
    nativeScheme: "whatsapp://",
  },
  {
    displayName: "Telegram",
    aliases: ["telegram", "tg"],
    baseUrl: "https://t.me/",
    nativeScheme: "tg://",
  },
  {
    displayName: "Instagram",
    aliases: ["instagram", "insta", "ig"],
    baseUrl: "https://www.instagram.com/",
    nativeScheme: "instagram://",
  },
  {
    displayName: "TikTok",
    aliases: ["tiktok", "tik tok"],
    baseUrl: "https://www.tiktok.com/",
    searchUrl: (q) => `https://www.tiktok.com/search?q=${encodeURIComponent(q)}`,
    nativeScheme: "snssdk1233://",
  },
  {
    displayName: "X (Twitter)",
    aliases: ["twitter", "x"],
    baseUrl: "https://x.com/",
    searchUrl: (q) => `https://x.com/search?q=${encodeURIComponent(q)}`,
    nativeScheme: "twitter://",
  },
  {
    displayName: "Facebook",
    aliases: ["facebook", "fb"],
    baseUrl: "https://www.facebook.com/",
    nativeScheme: "fb://",
  },
  {
    displayName: "Messenger",
    aliases: ["messenger", "facebook messenger"],
    baseUrl: "https://www.messenger.com/",
    nativeScheme: "fb-messenger://",
  },
  {
    displayName: "Discord",
    aliases: ["discord"],
    baseUrl: "https://discord.com/app",
    nativeScheme: "discord://",
  },
  {
    displayName: "Slack",
    aliases: ["slack"],
    baseUrl: "https://slack.com/signin",
    nativeScheme: "slack://",
  },
  {
    displayName: "Gmail",
    aliases: ["gmail"],
    baseUrl: "https://mail.google.com/",
    nativeScheme: "googlegmail://",
  },
  {
    displayName: "Google Maps",
    aliases: ["google maps", "maps"],
    baseUrl: "https://maps.google.com/",
    searchUrl: (q) => `https://maps.google.com/?q=${encodeURIComponent(q)}`,
    nativeScheme: "comgooglemaps://",
  },
  {
    displayName: "Waze",
    aliases: ["waze"],
    baseUrl: "https://waze.com/ul",
    searchUrl: (q) => `https://waze.com/ul?q=${encodeURIComponent(q)}`,
    nativeScheme: "waze://",
  },
  {
    displayName: "Uber",
    aliases: ["uber"],
    baseUrl: "https://m.uber.com/",
    nativeScheme: "uber://",
  },
  {
    displayName: "Netflix",
    aliases: ["netflix"],
    baseUrl: "https://www.netflix.com/",
    searchUrl: (q) => `https://www.netflix.com/search?q=${encodeURIComponent(q)}`,
    nativeScheme: "nflx://",
  },
  {
    displayName: "Amazon",
    aliases: ["amazon", "amazon shopping"],
    baseUrl: "https://www.amazon.com/",
    searchUrl: (q) => `https://www.amazon.com/s?k=${encodeURIComponent(q)}`,
  },
  {
    displayName: "Reddit",
    aliases: ["reddit"],
    baseUrl: "https://www.reddit.com/",
    searchUrl: (q) => `https://www.reddit.com/search/?q=${encodeURIComponent(q)}`,
    nativeScheme: "reddit://",
  },
  {
    displayName: "Google Calendar",
    aliases: ["calendar", "google calendar"],
    baseUrl: "https://calendar.google.com/",
    nativeScheme: "calshow://",
  },
  {
    displayName: "Google Drive",
    aliases: ["google drive", "drive"],
    baseUrl: "https://drive.google.com/",
    nativeScheme: "googledrive://",
  },
  {
    displayName: "Google Meet",
    aliases: ["google meet", "meet"],
    baseUrl: "https://meet.google.com/",
  },
  {
    displayName: "Zoom",
    aliases: ["zoom"],
    baseUrl: "https://zoom.us/join",
    nativeScheme: "zoomus://",
  },
  {
    displayName: "Notion",
    aliases: ["notion"],
    baseUrl: "https://www.notion.so/",
    nativeScheme: "notion://",
  },
  {
    displayName: "GitHub",
    aliases: ["github"],
    baseUrl: "https://github.com/",
  },
  {
    displayName: "LinkedIn",
    aliases: ["linkedin"],
    baseUrl: "https://www.linkedin.com/",
    nativeScheme: "linkedin://",
  },
  {
    displayName: "Twitch",
    aliases: ["twitch"],
    baseUrl: "https://www.twitch.tv/",
    nativeScheme: "twitch://",
  },
  {
    displayName: "Snapchat",
    aliases: ["snapchat", "snap"],
    baseUrl: "https://www.snapchat.com/",
    nativeScheme: "snapchat://",
  },
  {
    displayName: "Phone",
    aliases: ["phone", "dialer", "call app"],
    baseUrl: "tel:",
  },
  {
    displayName: "Messages",
    aliases: ["messages", "sms", "text app"],
    baseUrl: "sms:",
  },
  {
    displayName: "Mail",
    aliases: ["mail", "email"],
    baseUrl: "mailto:",
  },
  {
    displayName: "FaceTime",
    aliases: ["facetime"],
    baseUrl: "facetime:",
  },
];

export function resolveAppLaunch(
  appName: string,
  query?: string,
  customUrl?: string
): ResolvedAppLaunch {
  const cleanName = appName.trim();
  const normalized = cleanName.toLowerCase();
  const trimmedQuery = query?.trim();

  if (customUrl && customUrl.trim()) {
    const trimmedUrl = customUrl.trim();
    const isSafeScheme = /^(https?:\/\/|tel:|sms:|mailto:|spotify:|youtube:|whatsapp:|instagram:|discord:|slack:|zoomus:|facetime:)/i.test(
      trimmedUrl
    );
    if (isSafeScheme) {
      return {
        found: true,
        displayName: cleanName || "App",
        href: trimmedUrl,
        note: `Launch link prepared for ${cleanName || trimmedUrl}.`,
      };
    }
  }

  const match = APP_CATALOG.find(
    (entry) =>
      entry.aliases.includes(normalized) ||
      normalized.includes(entry.displayName.toLowerCase())
  );

  if (match) {
    const href =
      trimmedQuery && match.searchUrl ? match.searchUrl(trimmedQuery) : match.baseUrl;
    return {
      found: true,
      displayName: match.displayName,
      href,
      nativeScheme: match.nativeScheme,
      note: trimmedQuery
        ? `Ready to launch ${match.displayName} with search "${trimmedQuery}".`
        : `Ready to launch ${match.displayName}.`,
    };
  }

  // Fallback: Google search / web lookup for unknown app
  const fallbackQuery = trimmedQuery ? `${cleanName} ${trimmedQuery}` : cleanName;
  return {
    found: false,
    displayName: cleanName || "App",
    href: `https://www.google.com/search?q=${encodeURIComponent(fallbackQuery)}`,
    note: `No built-in URI scheme found for "${cleanName}". Prepared a web launch link instead.`,
  };
}

export function attemptDirectLinkLaunch(href: string): boolean {
  if (typeof document === "undefined") return false;
  try {
    const anchor = document.createElement("a");
    anchor.href = href;
    if (href.startsWith("http://") || href.startsWith("https://")) {
      anchor.target = "_blank";
      anchor.rel = "noopener noreferrer";
    }
    anchor.style.display = "none";
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    return true;
  } catch {
    return false;
  }
}
