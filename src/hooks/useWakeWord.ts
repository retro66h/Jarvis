import { useCallback, useEffect, useRef, useState } from "react";

interface SpeechRecognitionAlternativeLike {
  transcript: string;
  confidence: number;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike extends Event {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionErrorEventLike extends Event {
  error: string;
}

interface SpeechRecognitionLike extends EventTarget {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

const WAKE_WORD_REGEX = /\b(hey|hi|ok|okay|a)?\s*(jarvis|jarvas|jarves|jervis)\b/i;

export interface UseWakeWordOptions {
  enabled: boolean;
  paused: boolean;
  onWakeDetected: () => void;
}

export function useWakeWord({
  enabled,
  paused,
  onWakeDetected,
}: UseWakeWordOptions) {
  const [supported] = useState<boolean>(() => Boolean(getSpeechRecognitionCtor()));
  const [isListeningForWake, setIsListeningForWake] = useState(false);
  const [wakeError, setWakeError] = useState<string | null>(null);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const enabledRef = useRef(enabled);
  const pausedRef = useRef(paused);
  const onWakeRef = useRef(onWakeDetected);
  const cooldownUntilRef = useRef(0);
  const restartTimerRef = useRef<number | null>(null);

  enabledRef.current = enabled;
  pausedRef.current = paused;
  onWakeRef.current = onWakeDetected;

  const stopRecognition = useCallback(() => {
    if (restartTimerRef.current !== null) {
      window.clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
    const rec = recognitionRef.current;
    if (rec) {
      recognitionRef.current = null;
      rec.onresult = null;
      rec.onerror = null;
      rec.onend = null;
      try {
        rec.abort();
      } catch {
        // Ignore stop errors
      }
    }
    setIsListeningForWake(false);
  }, []);

  useEffect(() => {
    if (!enabled || paused) {
      stopRecognition();
      return;
    }

    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setWakeError(
        "Wake-word detection requires a browser with Web Speech API support (Chrome, Edge, or Safari)."
      );
      return;
    }

    let cancelled = false;
    setWakeError(null);

    const startRecognition = () => {
      if (cancelled || !enabledRef.current || pausedRef.current) return;

      const recognition = new Ctor();
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.lang = "en-US";

      recognition.onresult = (event: SpeechRecognitionEventLike) => {
        if (Date.now() < cooldownUntilRef.current) return;

        for (let i = event.resultIndex; i < event.results.length; i++) {
          const transcript = event.results[i]?.[0]?.transcript ?? "";
          if (WAKE_WORD_REGEX.test(transcript)) {
            cooldownUntilRef.current = Date.now() + 2500;
            stopRecognition();
            onWakeRef.current();
            return;
          }
        }
      };

      recognition.onerror = (event: SpeechRecognitionErrorEventLike) => {
        if (event.error === "not-allowed" || event.error === "service-not-allowed") {
          setWakeError("Microphone permission is required for 'Hey Jarvis' wake-word detection.");
          stopRecognition();
          return;
        }
        if (event.error === "no-speech" || event.error === "aborted") {
          return;
        }
      };

      recognition.onend = () => {
        setIsListeningForWake(false);
        if (!cancelled && enabledRef.current && !pausedRef.current) {
          restartTimerRef.current = window.setTimeout(() => {
            startRecognition();
          }, 350);
        }
      };

      recognitionRef.current = recognition;
      try {
        recognition.start();
        setIsListeningForWake(true);
      } catch {
        setIsListeningForWake(false);
      }
    };

    startRecognition();

    return () => {
      cancelled = true;
      stopRecognition();
    };
  }, [enabled, paused, stopRecognition]);

  return {
    supported,
    isListeningForWake,
    wakeError,
    clearWakeError: () => setWakeError(null),
  };
}
