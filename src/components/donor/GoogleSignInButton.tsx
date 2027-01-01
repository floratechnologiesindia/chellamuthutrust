import { useEffect, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { apiFetch } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';

interface GoogleAccountsId {
  initialize: (config: {
    client_id: string;
    callback: (response: { credential?: string }) => void;
    auto_select?: boolean;
    cancel_on_tap_outside?: boolean;
  }) => void;
  renderButton: (
    parent: HTMLElement,
    options: {
      type?: 'standard' | 'icon';
      theme?: 'outline' | 'filled_blue' | 'filled_black';
      size?: 'large' | 'medium' | 'small';
      text?: 'signin_with' | 'signup_with' | 'continue_with' | 'signin';
      shape?: 'rectangular' | 'pill' | 'circle' | 'square';
      width?: number | string;
    },
  ) => void;
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        id?: GoogleAccountsId;
      };
    };
  }
}

const GSI_SCRIPT_SRC = 'https://accounts.google.com/gsi/client';
let gsiLoadPromise: Promise<void> | null = null;
let cachedGoogleClientId: string | null | undefined = undefined;
let configPromise: Promise<string | null> | null = null;

function loadGoogleIdentityScript(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  if (window.google?.accounts?.id) return Promise.resolve();
  if (gsiLoadPromise) return gsiLoadPromise;

  gsiLoadPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${GSI_SCRIPT_SRC}"]`);
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error('Failed to load Google Sign-In')), { once: true });
      return;
    }

    const script = document.createElement('script');
    script.src = GSI_SCRIPT_SRC;
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => {
      gsiLoadPromise = null;
      reject(new Error('Failed to load Google Sign-In'));
    };
    document.head.appendChild(script);
  });

  return gsiLoadPromise;
}

async function resolveGoogleClientId(): Promise<string | null> {
  const buildTimeId = (import.meta.env.VITE_GOOGLE_CLIENT_ID || '').trim();
  if (buildTimeId) return buildTimeId;
  if (cachedGoogleClientId !== undefined) return cachedGoogleClientId;
  if (!configPromise) {
    configPromise = apiFetch('/api/auth/config')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { googleClientId?: string | null } | null) => {
        cachedGoogleClientId = data?.googleClientId?.trim() || null;
        return cachedGoogleClientId;
      })
      .catch(() => {
        cachedGoogleClientId = null;
        return null;
      });
  }
  return configPromise;
}

interface GoogleSignInButtonProps {
  onSuccess?: (userId?: string, verifiedPhone?: string, isNewUser?: boolean) => void;
  onError?: (message: string) => void;
}

export function GoogleSignInButton({ onSuccess, onError }: GoogleSignInButtonProps) {
  const { loginWithGoogle } = useAuth();
  const buttonContainerRef = useRef<HTMLDivElement>(null);
  const onSuccessRef = useRef(onSuccess);
  const onErrorRef = useRef(onError);
  const loginWithGoogleRef = useRef(loginWithGoogle);

  onSuccessRef.current = onSuccess;
  onErrorRef.current = onError;
  loginWithGoogleRef.current = loginWithGoogle;

  const [clientId, setClientId] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let active = true;
    resolveGoogleClientId().then((id) => {
      if (active) setClientId(id);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!clientId || !buttonContainerRef.current) return;
    let cancelled = false;

    loadGoogleIdentityScript()
      .then(() => {
        if (cancelled || !buttonContainerRef.current || !window.google?.accounts?.id) return;
        const container = buttonContainerRef.current;
        container.innerHTML = '';

        window.google.accounts.id.initialize({
          client_id: clientId,
          callback: async (response) => {
            if (!response.credential) {
              onErrorRef.current?.('Google sign-in was cancelled or did not return a credential.');
              return;
            }
            setSigningIn(true);
            try {
              const result = await loginWithGoogleRef.current(response.credential);
              if (!result.success) {
                onErrorRef.current?.(result.error || 'Google sign-in failed');
                return;
              }
              onSuccessRef.current?.(result.userId, result.phone, result.isNewUser);
            } catch (err) {
              onErrorRef.current?.(
                err instanceof Error ? err.message : 'Google sign-in failed',
              );
            } finally {
              setSigningIn(false);
            }
          },
        });

        const measured = Math.floor(container.getBoundingClientRect().width || container.offsetWidth || 356);
        const width = Math.min(Math.max(measured, 240), 400);
        window.google.accounts.id.renderButton(container, {
          type: 'standard',
          theme: 'outline',
          size: 'large',
          text: 'continue_with',
          shape: 'rectangular',
          width,
        });
        setReady(true);
      })
      .catch(() => {
        if (!cancelled) setReady(false);
      });

    return () => {
      cancelled = true;
    };
  }, [clientId]);

  if (!clientId) return null;

  return (
    <div className="space-y-3">
      <div className="relative flex items-center py-1">
        <div className="flex-grow border-t" style={{ borderColor: '#e5e7eb' }} />
        <span className="mx-3 flex-shrink text-xs uppercase tracking-wider" style={{ color: '#888' }}>
          or
        </span>
        <div className="flex-grow border-t" style={{ borderColor: '#e5e7eb' }} />
      </div>

      {signingIn ? (
        <div className="flex items-center justify-center gap-2 py-2.5 text-sm" style={{ color: '#666' }}>
          <Loader2 className="h-4 w-4 animate-spin" />
          Signing in with Google…
        </div>
      ) : (
        <div
          ref={buttonContainerRef}
          className="flex justify-center min-h-[44px]"
          aria-label="Continue with Google"
        />
      )}
      {!ready && !signingIn && (
        <p className="text-xs text-center" style={{ color: '#999' }}>
          Loading Google Sign-In…
        </p>
      )}
    </div>
  );
}
