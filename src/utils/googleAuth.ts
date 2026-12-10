import { GoogleAuthProvider, signInWithCredential } from 'firebase/auth';
import { auth } from '../firebase';

export const GOOGLE_OAUTH_CLIENT_ID =
  '626720783867-ul66eksotngpkb0ofmp79nuc31g3s14r.apps.googleusercontent.com';

export interface GoogleCredentialResponse {
  credential?: string;
  select_by?: string;
}

declare global {
  interface Window {
    google?: {
      accounts: {
        id: {
          initialize: (options: {
            client_id: string;
            callback: (response: GoogleCredentialResponse) => void | Promise<void>;
            auto_select?: boolean;
            cancel_on_tap_outside?: boolean;
            context?: string;
          }) => void;
          prompt: (momentListener?: (notification: {
            isNotDisplayed: () => boolean;
            isSkippedMoment: () => boolean;
            isDismissedMoment: () => boolean;
            getNotDisplayedReason: () => string;
            getSkippedReason: () => string;
            getDismissedReason: () => string;
          }) => void) => void;
          renderButton: (
            parent: HTMLElement,
            options: {
              type?: 'standard' | 'icon';
              theme?: 'outline' | 'filled_blue' | 'filled_black';
              size?: 'large' | 'medium' | 'small';
              text?: 'signin_with' | 'signup_with' | 'continue_with' | 'signin';
              shape?: 'rectangular' | 'pill' | 'circle' | 'square';
              logo_alignment?: 'left' | 'center';
              width?: number;
              locale?: string;
            }
          ) => void;
          cancel: () => void;
        };
      };
    };
  }
}

/**
 * Signs into Firebase Auth using a Google ID token credential
 * completely in-app with no external redirects.
 */
export async function authenticateWithGoogleIdToken(idToken: string): Promise<void> {
  const credential = GoogleAuthProvider.credential(idToken);
  await signInWithCredential(auth, credential);
}

/**
 * Initializes and renders the official Google Identity Services in-page button.
 * Works seamlessly in PWAs, TWAs (Trusted Web Activities), and mobile browsers
 * without triggering popup blockers or redirecting to localhost.
 */
export function mountGoogleSignInButton(
  container: HTMLElement,
  onSuccess: () => void,
  onError: (err: Error) => void
): () => void {
  let active = true;

  const tryMount = () => {
    if (!active || !container) return;
    if (typeof window === 'undefined' || !window.google?.accounts?.id) return;

    try {
      window.google.accounts.id.initialize({
        client_id: GOOGLE_OAUTH_CLIENT_ID,
        callback: async (response: GoogleCredentialResponse) => {
          if (!response.credential) {
            onError(new Error('No Google credential returned.'));
            return;
          }
          try {
            await authenticateWithGoogleIdToken(response.credential);
            onSuccess();
          } catch (err: unknown) {
            onError(err instanceof Error ? err : new Error(String(err)));
          }
        },
        auto_select: false,
        cancel_on_tap_outside: true,
      });

      container.innerHTML = '';
      window.google.accounts.id.renderButton(container, {
        type: 'standard',
        theme: 'filled_black',
        size: 'large',
        text: 'continue_with',
        shape: 'rectangular',
        width: 280,
      });
    } catch (err) {
      console.warn('Failed to render Google Sign-In button:', err);
    }
  };

  tryMount();

  // If GSI script is still loading, retry when loaded
  const interval = setInterval(() => {
    if (window.google?.accounts?.id) {
      tryMount();
      clearInterval(interval);
    }
  }, 200);

  const timeout = setTimeout(() => {
    clearInterval(interval);
  }, 4000);

  return () => {
    active = false;
    clearInterval(interval);
    clearTimeout(timeout);
    try {
      window.google?.accounts?.id?.cancel();
    } catch {
      // Ignore cleanup
    }
  };
}
