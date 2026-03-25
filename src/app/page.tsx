"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import Header from "@/components/Header";
import StepOne from "@/components/StepOne";
import StepTwo from "@/components/StepTwo";
import StepThree from "@/components/StepThree";
import { AppState, initialState } from "@/lib/types";
import { fetchStatus } from "@/lib/api";

const STORAGE_KEY = "edison_state";

export default function Home() {
  const [state, setState] = useState<AppState>(initialState);
  const [loaded, setLoaded] = useState(false);
  const [demoMode, setDemoMode] = useState(false);
  const [shouldGenerate, setShouldGenerate] = useState(false);
  const [numIndependent, setNumIndependent] = useState(1);
  const [numDependent, setNumDependent] = useState(3);
  const prevStep = useRef(state.currentStep);

  // Load saved state from localStorage on mount
  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        setState((prev) => ({ ...prev, ...parsed }));
      }
    } catch {
      // ignore
    }
    setLoaded(true);
  }, []);

  // Persist state to localStorage on change
  useEffect(() => {
    if (loaded) {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      } catch {
        // ignore
      }
    }
  }, [state, loaded]);

  // Check demo mode on mount
  useEffect(() => {
    fetchStatus()
      .then((data) => setDemoMode(data.demoMode))
      .catch(() => {});
  }, []);

  const goToStep = useCallback(
    (n: number) => {
      // If navigating to step 3, trigger generation (unless coming back)
      if (n === 3 && prevStep.current !== 3) {
        setShouldGenerate(true);
      } else {
        setShouldGenerate(false);
      }
      prevStep.current = n;
      setState((s) => ({ ...s, currentStep: n }));
      window.scrollTo({ top: 0, behavior: "smooth" });
    },
    []
  );

  const clearState = useCallback(() => {
    localStorage.removeItem(STORAGE_KEY);
    setState(initialState);
    setShouldGenerate(false);
    prevStep.current = 1;
  }, []);

  // Audit log helper
  const logAudit = useCallback(
    (action: string, details: Record<string, unknown>) => {
      setState((s) => {
        const log = [
          ...s.auditLog,
          { action, details, timestamp: new Date().toISOString() },
        ].slice(-50);
        return { ...s, auditLog: log };
      });
    },
    []
  );

  if (!loaded) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <div className="spinner spinner-lg" />
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col">
      {demoMode && (
        <div className="flex items-center justify-center gap-2 border-b border-sky-500/20 bg-sky-500/[0.07] px-4 py-2.5 text-xs text-sky-300">
          <span>Using demo data &mdash; add API keys for full search.</span>
          <a
            href="https://aistudio.google.com/apikey"
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium text-indigo-400 underline"
          >
            Gemini
          </a>
          <span className="text-sky-600">&middot;</span>
          <a
            href="https://patentsview.org/apis/keyrequest"
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium text-indigo-400 underline"
          >
            PatentsView
          </a>
        </div>
      )}

      <Header
        currentStep={state.currentStep}
        goToStep={goToStep}
        auditLog={state.auditLog}
        onClearState={clearState}
      />

      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-12 md:px-6">
        {state.currentStep === 1 && (
          <StepOne
            state={state}
            setState={setState}
            goToStep={goToStep}
          />
        )}
        {state.currentStep === 2 && (
          <StepTwo
            state={state}
            setState={setState}
            goToStep={goToStep}
            numIndependent={numIndependent}
            setNumIndependent={setNumIndependent}
            numDependent={numDependent}
            setNumDependent={setNumDependent}
          />
        )}
        {state.currentStep === 3 && (
          <StepThree
            state={state}
            setState={setState}
            goToStep={goToStep}
            shouldGenerate={shouldGenerate}
            numIndependent={numIndependent}
            numDependent={numDependent}
          />
        )}
      </main>
    </div>
  );
}
