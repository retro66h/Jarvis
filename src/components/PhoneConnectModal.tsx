import React, { useEffect, useState } from "react";
import QRCode from "qrcode";
import { X, Smartphone, Copy, Check, Share2, Download } from "lucide-react";
import { usePWAInstall } from "../hooks/usePWAInstall";

interface PhoneConnectModalProps {
  open: boolean;
  onClose: () => void;
}

export const PhoneConnectModal: React.FC<PhoneConnectModalProps> = ({
  open,
  onClose,
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [targetUrl, setTargetUrl] = useState<string>(() =>
    typeof window !== "undefined" ? window.location.origin : ""
  );
  const [qrDataUrl, setQrDataUrl] = useState<string>("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) return;
    let active = true;
    fetch("/api/app-info")
      .then((res) => res.json())
      .then((data: { appUrl?: string }) => {
        if (active && data.appUrl) {
          setTargetUrl(data.appUrl);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [open]);

  useEffect(() => {
    if (!open || !targetUrl) return;
    QRCode.toDataURL(targetUrl, {
      width: 220,
      margin: 2,
      color: {
        dark: "#E2E8F0",
        light: "#0B1220",
      },
    })
      .then((url) => setQrDataUrl(url))
      .catch(() => setQrDataUrl(""));
  }, [open, targetUrl]);

  if (!open) return null;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(targetUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleNativeShare = async () => {
    if (typeof navigator.share !== "function") {
      await handleCopy();
      return;
    }
    try {
      await navigator.share({
        title: "J.A.R.V.I.S. Voice Core",
        text: "Open J.A.R.V.I.S. on your phone",
        url: targetUrl,
      });
    } catch {
      // User cancelled share
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="phone-connect-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
    >
      <div className="w-full max-w-md bg-[#0B111C] border border-slate-800 rounded-2xl p-6 shadow-2xl space-y-5">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <Smartphone className="w-5 h-5 text-cyan-300 shrink-0" />
            <h2
              id="phone-connect-title"
              className="font-display text-lg font-semibold text-slate-100"
            >
              Use & Install on Your Phone
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800/70 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* QR Code for instant desktop-to-phone handoff */}
        <div className="flex flex-col items-center gap-3 p-4 rounded-xl bg-[#070B12] border border-slate-800/80">
          {qrDataUrl ? (
            <img
              src={qrDataUrl}
              alt="QR code to open J.A.R.V.I.S. on your phone"
              className="w-44 h-44 rounded-lg border border-cyan-500/25"
            />
          ) : (
            <div className="w-44 h-44 rounded-lg border border-slate-800 flex items-center justify-center text-xs text-slate-500">
              Generating QR...
            </div>
          )}
          <p className="text-xs text-slate-400 text-center leading-relaxed">
            Scan with your phone camera to open J.A.R.V.I.S. with microphone, camera vision, GPS, and one-tap call &amp; SMS tools.
          </p>

          <div className="w-full flex items-center gap-2 pt-1">
            <button
              type="button"
              onClick={handleCopy}
              className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg border border-slate-800 bg-[#0F1726] text-xs font-medium text-slate-200 hover:border-cyan-400/40 transition-colors cursor-pointer"
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5 text-cyan-300" />
                  <span>Copied Link</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 text-slate-400" />
                  <span>Copy Link</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleNativeShare}
              className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg border border-slate-800 bg-[#0F1726] text-xs font-medium text-slate-200 hover:border-cyan-400/40 transition-colors cursor-pointer"
            >
              <Share2 className="w-3.5 h-3.5 text-cyan-300" />
              <span>Share</span>
            </button>
          </div>
        </div>

        {/* Install Guide / Direct PWA Install */}
        <div className="space-y-3 text-xs text-slate-300 leading-relaxed">
          {!isInstalled && isInstallable && (
            <button
              type="button"
              onClick={() => install()}
              className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-cyan-500 text-slate-950 font-semibold text-sm hover:bg-cyan-400 transition-colors cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>Install App to Home Screen</span>
            </button>
          )}

          {isIOS ? (
            <div className="p-3.5 rounded-xl bg-[#0F1726]/80 border border-slate-800 space-y-1">
              <p className="font-semibold text-slate-100">iPhone / iPad (Safari)</p>
              <p className="text-slate-400">
                1. Tap the <strong>Share</strong> icon in Safari&apos;s toolbar.<br />
                2. Scroll down and tap <strong>Add to Home Screen</strong>.
              </p>
            </div>
          ) : (
            <div className="p-3.5 rounded-xl bg-[#0F1726]/80 border border-slate-800 space-y-1">
              <p className="font-semibold text-slate-100">Install on iPhone or Android</p>
              <p className="text-slate-400">
                On Android Chrome, tap <strong>Install app</strong> in the browser menu. On iPhone Safari, tap <strong>Share</strong> then <strong>Add to Home Screen</strong>.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
