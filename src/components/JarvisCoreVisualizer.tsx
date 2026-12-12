import React, { useEffect, useRef } from "react";
import { Mic, MicOff, Square, Loader2, Volume2 } from "lucide-react";
import type { AssistantState } from "../types/jarvis";

interface JarvisCoreVisualizerProps {
  state: AssistantState;
  inputAnalyserRef: React.RefObject<AnalyserNode | null>;
  outputAnalyserRef: React.RefObject<AnalyserNode | null>;
  isOutputMuted: boolean;
  onMicToggle: () => void;
  onInterrupt: () => void;
}

interface PulseRipple {
  radius: number;
  alpha: number;
  color: string;
}

const STATE_PALETTES: Record<
  AssistantState,
  {
    primary: string;
    secondary: string;
    accentAmber: string;
    glowRgba: string;
    label: string;
    hint: string;
  }
> = {
  standby: {
    primary: "#38BDF8",
    secondary: "#0EA5E9",
    accentAmber: "#F59E0B",
    glowRgba: "rgba(56, 189, 248, 0.24)",
    label: "Standby",
    hint: "At your service — tap the reactor core or say 'Hey Jarvis'",
  },
  connecting: {
    primary: "#F59E0B",
    secondary: "#38BDF8",
    accentAmber: "#FBBF24",
    glowRgba: "rgba(245, 158, 11, 0.3)",
    label: "Calibrating",
    hint: "Initializing holographic voice link...",
  },
  listening: {
    primary: "#22D3EE",
    secondary: "#67E8F9",
    accentAmber: "#F59E0B",
    glowRgba: "rgba(34, 211, 238, 0.38)",
    label: "Listening",
    hint: "Speak naturally — tap again to stand down",
  },
  thinking: {
    primary: "#F59E0B",
    secondary: "#38BDF8",
    accentAmber: "#FBBF24",
    glowRgba: "rgba(245, 158, 11, 0.36)",
    label: "Computing",
    hint: "Analyzing diagnostics & preparing response...",
  },
  speaking: {
    primary: "#38BDF8",
    secondary: "#7DD3FC",
    accentAmber: "#F59E0B",
    glowRgba: "rgba(56, 189, 248, 0.44)",
    label: "Speaking",
    hint: "Voice output active — speak anytime to interrupt",
  },
};

export const JarvisCoreVisualizer: React.FC<JarvisCoreVisualizerProps> = ({
  state,
  inputAnalyserRef,
  outputAnalyserRef,
  isOutputMuted,
  onMicToggle,
  onInterrupt,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef<AssistantState>(state);
  const holdTimerRef = useRef<number | null>(null);
  const holdTriggeredRef = useRef(false);
  stateRef.current = state;

  const clearHoldTimer = () => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
  };

  useEffect(() => {
    return () => clearHoldTimer();
  }, []);

  const handleCorePointerDown = () => {
    clearHoldTimer();
    holdTriggeredRef.current = false;
    if (stateRef.current !== "standby") return;
    holdTimerRef.current = window.setTimeout(() => {
      holdTriggeredRef.current = true;
      if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
        navigator.vibrate([35, 45, 35]);
      }
      if (stateRef.current === "standby") {
        onMicToggle();
      }
    }, 500);
  };

  const handleCorePointerUpOrCancel = () => {
    clearHoldTimer();
  };

  const handleCoreClick = () => {
    if (holdTriggeredRef.current) {
      holdTriggeredRef.current = false;
      return;
    }
    onMicToggle();
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const prefersReducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let width = 420;
    let height = 420;
    let resizeRafId = 0;

    const applyResize = () => {
      const rect = container.getBoundingClientRect();
      const size = Math.max(160, Math.min(Math.round(rect.width || 420), 440));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const targetPixelSize = Math.floor(size * dpr);
      if (
        size === width &&
        canvas.width === targetPixelSize &&
        canvas.height === targetPixelSize
      ) {
        return;
      }
      width = size;
      height = size;
      canvas.width = targetPixelSize;
      canvas.height = targetPixelSize;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    applyResize();
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(resizeRafId);
      resizeRafId = requestAnimationFrame(applyResize);
    });
    observer.observe(container);

    const freqData = new Uint8Array(128);
    const smoothedBins = new Float32Array(72);
    const ripples: PulseRipple[] = [];
    let smoothedEnergy = 0;
    let lastRippleAt = 0;
    let phase = 0;
    let lastTs = performance.now();
    let rafId = 0;

    const renderFrame = (now: number) => {
      const dt = Math.min(0.05, (now - lastTs) / 1000);
      lastTs = now;

      const currentState = stateRef.current;
      const palette = STATE_PALETTES[currentState];
      const cx = width / 2;
      const cy = height / 2;
      const baseRadius = Math.min(width, height) * 0.22;

      const activeAnalyser =
        currentState === "speaking"
          ? outputAnalyserRef.current
          : currentState === "listening"
          ? inputAnalyserRef.current
          : null;

      let rawEnergy = 0;
      if (activeAnalyser) {
        activeAnalyser.getByteFrequencyData(freqData);
        let sum = 0;
        const binCount = 72;
        for (let i = 0; i < binCount; i++) {
          const val = freqData[i % freqData.length] / 255;
          smoothedBins[i] = smoothedBins[i] * 0.7 + val * 0.3;
          sum += smoothedBins[i];
        }
        rawEnergy = sum / binCount;
      } else {
        for (let i = 0; i < 72; i++) {
          const synthetic =
            currentState === "thinking" || currentState === "connecting"
              ? 0.18 + 0.15 * Math.sin(phase * 3.8 + i * 0.35)
              : 0.05 + 0.025 * Math.sin(phase * 1.4 + i * 0.25);
          smoothedBins[i] = smoothedBins[i] * 0.85 + Math.max(0, synthetic) * 0.15;
          rawEnergy += smoothedBins[i];
        }
        rawEnergy /= 72;
      }

      smoothedEnergy = smoothedEnergy * 0.78 + rawEnergy * 0.22;

      const speedFactor = prefersReducedMotion
        ? 0.08
        : currentState === "thinking" || currentState === "connecting"
        ? 2.1
        : currentState === "speaking"
        ? 1.4 + smoothedEnergy * 1.65
        : currentState === "listening"
        ? 1.05 + smoothedEnergy * 1.25
        : 0.42;
      phase += dt * speedFactor;

      // Spawn outward acoustic ripples
      if (
        !prefersReducedMotion &&
        (currentState === "speaking" || currentState === "listening") &&
        smoothedEnergy > 0.13 &&
        now - lastRippleAt > 250
      ) {
        ripples.push({
          radius: baseRadius * 1.22,
          alpha: Math.min(0.68, 0.28 + smoothedEnergy * 0.8),
          color: palette.primary,
        });
        lastRippleAt = now;
      } else if (
        !prefersReducedMotion &&
        (currentState === "thinking" || currentState === "connecting") &&
        now - lastRippleAt > 600
      ) {
        ripples.push({
          radius: baseRadius * 1.15,
          alpha: 0.45,
          color: palette.accentAmber,
        });
        lastRippleAt = now;
      }

      ctx.clearRect(0, 0, width, height);

      // 1. Subtle Holographic Polar Backdrop Grid
      ctx.save();
      ctx.strokeStyle = "rgba(56, 189, 248, 0.06)";
      ctx.lineWidth = 1;
      for (const mult of [1.32, 1.62, 1.94]) {
        ctx.beginPath();
        ctx.arc(cx, cy, baseRadius * mult, 0, Math.PI * 2);
        ctx.stroke();
      }
      // Subtle crosshair axes
      ctx.beginPath();
      ctx.moveTo(cx - baseRadius * 2.02, cy);
      ctx.lineTo(cx - baseRadius * 1.72, cy);
      ctx.moveTo(cx + baseRadius * 1.72, cy);
      ctx.lineTo(cx + baseRadius * 2.02, cy);
      ctx.moveTo(cx, cy - baseRadius * 2.02);
      ctx.lineTo(cx, cy - baseRadius * 1.72);
      ctx.moveTo(cx, cy + baseRadius * 1.72);
      ctx.lineTo(cx, cy + baseRadius * 2.02);
      ctx.strokeStyle = "rgba(245, 158, 11, 0.28)";
      ctx.stroke();
      ctx.restore();

      // 2. Ambient Core Glow
      const auraRadius = baseRadius * (1.95 + smoothedEnergy * 0.9);
      const auraGrad = ctx.createRadialGradient(
        cx,
        cy,
        baseRadius * 0.35,
        cx,
        cy,
        auraRadius
      );
      auraGrad.addColorStop(0, palette.glowRgba);
      auraGrad.addColorStop(0.55, "rgba(14, 165, 233, 0.08)");
      auraGrad.addColorStop(1, "rgba(6, 9, 15, 0)");
      ctx.fillStyle = auraGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, auraRadius, 0, Math.PI * 2);
      ctx.fill();

      // 3. Expanding Acoustic Ripples
      for (let i = ripples.length - 1; i >= 0; i--) {
        const r = ripples[i];
        r.radius += dt * (currentState === "speaking" ? 135 : 92);
        r.alpha -= dt * 0.65;
        if (r.alpha <= 0 || r.radius > width * 0.49) {
          ripples.splice(i, 1);
          continue;
        }
        ctx.save();
        ctx.strokeStyle = r.color;
        ctx.globalAlpha = Math.max(0, r.alpha);
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(cx, cy, r.radius, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // 4. Outer Stark Targeting Compass Ticks (72 precision graduations)
      const tickRingRadius = baseRadius * 1.84;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(phase * 0.14);
      for (let i = 0; i < 72; i++) {
        const angle = (i / 72) * Math.PI * 2;
        const isCardinal = i % 18 === 0;
        const isMajor = i % 6 === 0;
        const inner = tickRingRadius - (isCardinal ? 11 : isMajor ? 7 : 3);
        const outer = tickRingRadius + (isCardinal ? 4 : 0);
        ctx.strokeStyle = isCardinal
          ? "rgba(245, 158, 11, 0.72)"
          : isMajor
          ? "rgba(56, 189, 248, 0.45)"
          : "rgba(148, 163, 184, 0.16)";
        ctx.lineWidth = isCardinal ? 2 : isMajor ? 1.3 : 1;
        ctx.beginPath();
        ctx.moveTo(Math.cos(angle) * inner, Math.sin(angle) * inner);
        ctx.lineTo(Math.cos(angle) * outer, Math.sin(angle) * outer);
        ctx.stroke();
      }
      ctx.restore();

      // 5. Dual Counter-Rotating Holographic Caliper Arcs (Cyan + Amber-Gold)
      const outerArcRadius = baseRadius * 1.66;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(-phase * 0.36);
      ctx.strokeStyle = palette.primary;
      ctx.globalAlpha = currentState === "standby" ? 0.34 : 0.72;
      ctx.lineWidth = 2;
      for (let seg = 0; seg < 4; seg++) {
        const start = seg * (Math.PI / 2) + 0.14;
        const end = start + 0.95;
        ctx.beginPath();
        ctx.arc(0, 0, outerArcRadius, start, end);
        ctx.stroke();
      }
      ctx.restore();

      // Inner amber diagnostic sweep brackets
      const amberArcRadius = baseRadius * 1.54;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(phase * 0.62);
      ctx.strokeStyle = palette.accentAmber;
      ctx.globalAlpha =
        currentState === "thinking" || currentState === "connecting" ? 0.85 : 0.32;
      ctx.lineWidth = 1.5;
      for (let seg = 0; seg < 2; seg++) {
        const start = seg * Math.PI + 0.25;
        const end = start + 0.65;
        ctx.beginPath();
        ctx.arc(0, 0, amberArcRadius, start, end);
        ctx.stroke();
      }
      ctx.restore();

      // 6. Iconic 10-Coil Iron Man Arc Reactor Ring (pulses with real energy)
      const coilInner = baseRadius * 1.06;
      const coilOuter = baseRadius * (1.2 + smoothedEnergy * 0.08);
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(phase * 0.08);
      for (let i = 0; i < 10; i++) {
        const centerAngle = (i / 10) * Math.PI * 2;
        const halfSpan = 0.21;
        const binSample = smoothedBins[(i * 7) % 72];
        const energyBoost = Math.min(1, 0.35 + binSample * 1.3 + smoothedEnergy * 0.7);

        ctx.beginPath();
        ctx.arc(0, 0, coilOuter, centerAngle - halfSpan, centerAngle + halfSpan);
        ctx.arc(0, 0, coilInner, centerAngle + halfSpan, centerAngle - halfSpan, true);
        ctx.closePath();

        ctx.fillStyle =
          currentState === "thinking" || currentState === "connecting"
            ? `rgba(245, 158, 11, ${0.18 + energyBoost * 0.32})`
            : `rgba(56, 189, 248, ${0.14 + energyBoost * 0.38})`;
        ctx.strokeStyle =
          currentState === "thinking" || currentState === "connecting"
            ? palette.accentAmber
            : palette.primary;
        ctx.lineWidth = 1.25;
        ctx.globalAlpha = 0.5 + energyBoost * 0.45;
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();

      // 7. Audio-Reactive Radial Harmonic Bars (72 bins outside reactor coils)
      const spectrumBase = baseRadius * 1.27;
      const maxBarGain =
        currentState === "speaking" || currentState === "listening"
          ? baseRadius * 0.44
          : baseRadius * 0.18;

      ctx.save();
      ctx.translate(cx, cy);
      for (let i = 0; i < 72; i++) {
        const angle = (i / 72) * Math.PI * 2 - Math.PI / 2;
        const amp = smoothedBins[i];
        const barLen = 3 + amp * maxBarGain;
        const x1 = Math.cos(angle) * spectrumBase;
        const y1 = Math.sin(angle) * spectrumBase;
        const x2 = Math.cos(angle) * (spectrumBase + barLen);
        const y2 = Math.sin(angle) * (spectrumBase + barLen);

        ctx.strokeStyle = i % 6 === 0 ? palette.accentAmber : palette.primary;
        ctx.globalAlpha =
          i % 6 === 0
            ? 0.38 + Math.min(0.6, amp)
            : 0.26 + Math.min(0.74, amp * 1.25);
        ctx.lineWidth = 2;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
      }
      ctx.restore();

      // 8. Continuous Luminous Inner Voice Trace
      const wavePoints = 72;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.beginPath();
      for (let i = 0; i <= wavePoints; i++) {
        const idx = i % wavePoints;
        const angle = (idx / wavePoints) * Math.PI * 2;
        const binOffset = smoothedBins[idx] * baseRadius * 0.2;
        const harmonic =
          currentState === "thinking"
            ? Math.sin(angle * 5 + phase * 4.5) * 4.5
            : Math.sin(angle * 3 - phase * 2.5) * (1.5 + smoothedEnergy * 7);
        const r = baseRadius * 1.01 + binOffset + harmonic;
        const px = Math.cos(angle) * r;
        const py = Math.sin(angle) * r;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.strokeStyle = palette.primary;
      ctx.globalAlpha = currentState === "standby" ? 0.5 : 0.92;
      ctx.lineWidth = 1.75;
      ctx.shadowColor = palette.primary;
      ctx.shadowBlur = currentState === "standby" ? 10 : 20;
      ctx.stroke();
      ctx.restore();

      rafId = requestAnimationFrame(renderFrame);
    };

    rafId = requestAnimationFrame(renderFrame);
    return () => {
      cancelAnimationFrame(rafId);
      cancelAnimationFrame(resizeRafId);
      observer.disconnect();
    };
  }, [inputAnalyserRef, outputAnalyserRef]);

  const meta = STATE_PALETTES[state];
  const isSessionActive = state !== "standby";

  return (
    <div className="flex flex-col items-center justify-center w-full select-none">
      {/* Canvas Stage + Centered Arc Reactor Core Button */}
      <div
        ref={containerRef}
        className="relative flex items-center justify-center w-full max-w-[420px] aspect-square"
      >
        {/* Subtle Stark HUD Corner Brackets */}
        <span
          aria-hidden="true"
          className="absolute top-3 left-3 w-4 h-4 border-t border-l border-cyan-400/35 pointer-events-none"
        />
        <span
          aria-hidden="true"
          className="absolute top-3 right-3 w-4 h-4 border-t border-r border-cyan-400/35 pointer-events-none"
        />
        <span
          aria-hidden="true"
          className="absolute bottom-3 left-3 w-4 h-4 border-b border-l border-cyan-400/35 pointer-events-none"
        />
        <span
          aria-hidden="true"
          className="absolute bottom-3 right-3 w-4 h-4 border-b border-r border-cyan-400/35 pointer-events-none"
        />

        <canvas
          ref={canvasRef}
          aria-hidden="true"
          className="absolute inset-0 w-full h-full block pointer-events-none"
        />

        {/* Primary Interactive Arc Reactor Core Button */}
        <button
          type="button"
          onPointerDown={handleCorePointerDown}
          onPointerUp={handleCorePointerUpOrCancel}
          onPointerCancel={handleCorePointerUpOrCancel}
          onPointerLeave={handleCorePointerUpOrCancel}
          onClick={handleCoreClick}
          aria-label={
            isSessionActive
              ? "Stop voice session and return to standby"
              : "Tap or hold 0.5 seconds to speak with J.A.R.V.I.S."
          }
          className={`group relative z-10 flex items-center justify-center w-24 h-24 sm:w-28 sm:h-28 rounded-full border transition-all duration-150 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-cyan-400 cursor-pointer ${
            state === "listening"
              ? "bg-cyan-950/85 border-cyan-300/85 text-cyan-100 shadow-[0_0_40px_rgba(34,211,238,0.5)] scale-105"
              : state === "speaking"
              ? "bg-sky-950/85 border-sky-300/85 text-sky-100 shadow-[0_0_44px_rgba(56,189,248,0.55)]"
              : state === "thinking" || state === "connecting"
              ? "bg-amber-950/65 border-amber-400/80 text-amber-200 shadow-[0_0_34px_rgba(245,158,11,0.4)]"
              : "bg-[#091221]/92 border-cyan-400/50 text-cyan-200 hover:border-cyan-300 hover:bg-cyan-950/55 hover:shadow-[0_0_32px_rgba(56,189,248,0.34)] active:scale-95"
          }`}
        >
          <span
            aria-hidden="true"
            className="absolute inset-1.5 rounded-full border border-cyan-200/15 pointer-events-none"
          />
          <span
            aria-hidden="true"
            className="absolute inset-3.5 rounded-full border border-amber-400/20 pointer-events-none"
          />
          {state === "connecting" ? (
            <Loader2 className="w-8 h-8 animate-spin" />
          ) : state === "speaking" ? (
            <Volume2 className="w-8 h-8" />
          ) : isSessionActive ? (
            <div className="flex flex-col items-center gap-1">
              <Mic className="w-7 h-7" />
              <span className="text-[10px] font-mono tracking-wider uppercase opacity-85">
                Online
              </span>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-1">
              <Mic className="w-8 h-8 transition-transform duration-150 group-hover:scale-110" />
            </div>
          )}
        </button>
      </div>

      {/* Explicit State & Action Controls */}
      <div className="mt-2 flex flex-col items-center text-center gap-2">
        <div className="flex items-center gap-2.5 text-sm font-medium">
          <span
            className={`font-display tracking-wide ${
              state === "thinking" || state === "connecting"
                ? "text-amber-300"
                : state === "speaking"
                ? "text-sky-300"
                : "text-cyan-300"
            }`}
          >
            {meta.label}
          </span>
          <span aria-hidden="true" className="text-slate-600">
            ·
          </span>
          <span className="text-slate-300 text-sm">{meta.hint}</span>
        </div>

        <div className="flex items-center gap-3 mt-1">
          <button
            type="button"
            onClick={onMicToggle}
            className={`min-h-[40px] inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-medium transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-400 ${
              isSessionActive
                ? "bg-rose-500/15 text-rose-200 border border-rose-500/35 hover:bg-rose-500/25"
                : "bg-cyan-500/15 text-cyan-200 border border-cyan-400/40 hover:bg-cyan-500/25"
            }`}
          >
            {isSessionActive ? (
              <>
                <MicOff className="w-3.5 h-3.5" />
                <span>Stop Listening</span>
              </>
            ) : (
              <>
                <Mic className="w-3.5 h-3.5" />
                <span>Tap to Speak</span>
              </>
            )}
          </button>

          {state === "speaking" && (
            <button
              type="button"
              onClick={onInterrupt}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium bg-slate-800/80 text-slate-200 border border-slate-700 hover:bg-slate-700/80 transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-400"
            >
              <Square className="w-3 h-3 fill-current" />
              <span>Stop Audio</span>
            </button>
          )}

          {isOutputMuted && (
            <span className="text-xs text-amber-300 font-mono">Audio Muted</span>
          )}
        </div>
      </div>
    </div>
  );
};
