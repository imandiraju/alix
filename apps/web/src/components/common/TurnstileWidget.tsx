import React, { useEffect, useRef, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { REALTIME_URL } from '../../services/socket';

declare global {
  interface Window {
    turnstile?: {
      render: (
        container: HTMLElement,
        options: {
          sitekey: string;
          theme?: 'light' | 'dark' | 'auto';
          size?: 'normal' | 'compact' | 'flexible';
          action?: string;
          callback?: (token: string) => void;
          'expired-callback'?: () => void;
          'error-callback'?: () => void;
        }
      ) => string;
      reset: (widgetId?: string) => void;
      remove: (widgetId?: string) => void;
    };
  }
}

interface SecurityConfigResponse {
  turnstileEnabled: boolean;
  turnstileSiteKey: string | null;
}

const ENV_SITE_KEY = (((import.meta as any).env?.VITE_TURNSTILE_SITE_KEY as string) || '').trim();

let cachedConfigPromise: Promise<SecurityConfigResponse> | null = null;
let turnstileScriptPromise: Promise<void> | null = null;

function fetchSecurityConfig(): Promise<SecurityConfigResponse> {
  if (!cachedConfigPromise) {
    cachedConfigPromise = fetch(`${REALTIME_URL}/api/auth/security-config`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => ({
        turnstileEnabled: Boolean(data?.turnstileEnabled),
        turnstileSiteKey:
          (typeof data?.turnstileSiteKey === 'string' && data.turnstileSiteKey.trim()) ||
          ENV_SITE_KEY ||
          null,
      }))
      .catch(() => ({
        turnstileEnabled: Boolean(ENV_SITE_KEY),
        turnstileSiteKey: ENV_SITE_KEY || null,
      }));
  }
  return cachedConfigPromise;
}

function loadTurnstileScript(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  if (window.turnstile) return Promise.resolve();
  if (turnstileScriptPromise) return turnstileScriptPromise;

  turnstileScriptPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[data-alix-turnstile="true"]'
    );
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error('Failed to load Cloudflare Turnstile')), {
        once: true,
      });
      return;
    }

    const script = document.createElement('script');
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    script.async = true;
    script.defer = true;
    script.dataset.alixTurnstile = 'true';
    script.onload = () => resolve();
    script.onerror = () => {
      turnstileScriptPromise = null;
      reject(new Error('Failed to load Cloudflare Turnstile'));
    };
    document.head.appendChild(script);
  });

  return turnstileScriptPromise;
}

export interface TurnstileWidgetProps {
  action: 'login' | 'register' | 'otp';
  resetKey?: number;
  onTokenChange: (token: string | null) => void;
  onRequirementChange?: (required: boolean) => void;
}

export const TurnstileWidget: React.FC<TurnstileWidgetProps> = ({
  action,
  resetKey = 0,
  onTokenChange,
  onRequirementChange,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const widgetIdRef = useRef<string | null>(null);
  const onTokenChangeRef = useRef(onTokenChange);
  const onRequirementChangeRef = useRef(onRequirementChange);

  onTokenChangeRef.current = onTokenChange;
  onRequirementChangeRef.current = onRequirementChange;

  const [siteKey, setSiteKey] = useState<string | null>(ENV_SITE_KEY || null);
  const [enabled, setEnabled] = useState<boolean>(false);
  const [loadFailed, setLoadFailed] = useState<boolean>(false);

  // Discover server-side Turnstile status cleanly on mount
  useEffect(() => {
    let active = true;
    fetchSecurityConfig().then((cfg) => {
      if (!active) return;
      const effectiveKey = cfg.turnstileSiteKey || ENV_SITE_KEY || null;
      const isRequired = Boolean(cfg.turnstileEnabled && effectiveKey);
      setSiteKey(effectiveKey);
      setEnabled(Boolean(effectiveKey && (cfg.turnstileEnabled || ENV_SITE_KEY)));
      onRequirementChangeRef.current?.(isRequired);
    });
    return () => {
      active = false;
    };
  }, []);

  // Mount Cloudflare Turnstile widget explicitly once enabled + siteKey available
  useEffect(() => {
    if (!enabled || !siteKey || !containerRef.current) return;
    let cancelled = false;

    loadTurnstileScript()
      .then(() => {
        if (cancelled || !containerRef.current || !window.turnstile) return;

        // Clean any previous widget instance
        if (widgetIdRef.current) {
          try {
            window.turnstile.remove(widgetIdRef.current);
          } catch {
            // ignore
          }
          widgetIdRef.current = null;
        }

        setLoadFailed(false);
        widgetIdRef.current = window.turnstile.render(containerRef.current, {
          sitekey: siteKey,
          theme: 'light',
          size: 'flexible',
          action,
          callback: (token: string) => {
            onTokenChangeRef.current(token);
          },
          'expired-callback': () => {
            onTokenChangeRef.current(null);
          },
          'error-callback': () => {
            onTokenChangeRef.current(null);
          },
        });
      })
      .catch(() => {
        if (!cancelled) {
          setLoadFailed(true);
          onTokenChangeRef.current(null);
        }
      });

    return () => {
      cancelled = true;
      if (widgetIdRef.current && window.turnstile) {
        try {
          window.turnstile.remove(widgetIdRef.current);
        } catch {
          // ignore
        }
        widgetIdRef.current = null;
      }
    };
  }, [enabled, siteKey, action]);

  // Reset token automatically when parent increments resetKey (e.g. after failed submit)
  useEffect(() => {
    if (resetKey === 0) return;
    onTokenChangeRef.current(null);
    if (widgetIdRef.current && window.turnstile) {
      try {
        window.turnstile.reset(widgetIdRef.current);
      } catch {
        // ignore
      }
    }
  }, [resetKey]);

  if (!enabled || !siteKey) {
    return null;
  }

  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500">
        <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
        <span>Cloudflare bot protection</span>
      </div>
      <div
        ref={containerRef}
        className="min-h-[65px] flex items-center justify-center rounded-xl overflow-hidden"
      />
      {loadFailed && (
        <p className="text-[11px] text-rose-600">
          Security widget could not load. Please disable ad blockers for Cloudflare or refresh.
        </p>
      )}
    </div>
  );
};

export default TurnstileWidget;
