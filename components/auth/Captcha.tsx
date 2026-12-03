"use client";

import React, { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';

/**
 * Cloudflare Turnstile CAPTCHA for sign-in, sign-up and password reset.
 *
 * Off unless NEXT_PUBLIC_TURNSTILE_SITE_KEY is set. To turn it on:
 *   1. Create a Turnstile widget in Cloudflare; copy the site key + secret.
 *   2. Supabase → Authentication → Attack Protection → enable CAPTCHA,
 *      provider Turnstile, paste the secret.
 *   3. Set NEXT_PUBLIC_TURNSTILE_SITE_KEY and redeploy.
 * Supabase Auth then rejects any sign-in/sign-up/reset without a valid
 * token, including direct API calls that skip this app.
 */
export const CAPTCHA_SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
export const captchaEnabled = Boolean(CAPTCHA_SITE_KEY);

export interface CaptchaHandle {
  /** Tokens are single-use: call after every submit attempt. */
  reset: () => void;
}

declare global {
  interface Window {
    turnstile?: {
      render: (el: HTMLElement, opts: Record<string, unknown>) => string;
      reset: (id?: string) => void;
      remove: (id: string) => void;
    };
  }
}

const SCRIPT_SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
let scriptPromise: Promise<void> | null = null;

function loadScript(): Promise<void> {
  if (window.turnstile) return Promise.resolve();
  scriptPromise ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = SCRIPT_SRC;
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => {
      scriptPromise = null;
      reject(new Error('Could not load the security check.'));
    };
    document.head.appendChild(s);
  });
  return scriptPromise;
}

export const Captcha = forwardRef<CaptchaHandle, { onToken: (token: string | null) => void }>(
  function Captcha({ onToken }, ref) {
    const container = useRef<HTMLDivElement>(null);
    const widgetId = useRef<string | null>(null);
    const onTokenRef = useRef(onToken);
    onTokenRef.current = onToken;

    useImperativeHandle(ref, () => ({
      reset: () => {
        onTokenRef.current(null);
        if (widgetId.current) window.turnstile?.reset(widgetId.current);
      },
    }));

    useEffect(() => {
      if (!captchaEnabled || !container.current) return;
      let cancelled = false;

      loadScript()
        .then(() => {
          if (cancelled || !container.current || !window.turnstile) return;
          widgetId.current = window.turnstile.render(container.current, {
            sitekey: CAPTCHA_SITE_KEY,
            callback: (token: string) => onTokenRef.current(token),
            'expired-callback': () => onTokenRef.current(null),
            'error-callback': () => onTokenRef.current(null),
          });
        })
        .catch(() => onTokenRef.current(null));

      return () => {
        cancelled = true;
        if (widgetId.current) window.turnstile?.remove(widgetId.current);
        widgetId.current = null;
      };
    }, []);

    if (!captchaEnabled) return null;
    return <div ref={container} className="flex justify-center min-h-[65px]" />;
  }
);
