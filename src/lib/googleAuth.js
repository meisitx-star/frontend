const GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID || "632382344260-kn39pcp1dlm6tk1dm9tsus3lfo0pua9p.apps.googleusercontent.com";

let tokenClient = null;

export function loadGoogleScript() {
  if (typeof window === 'undefined') return Promise.resolve(false);
  if (window.google?.accounts?.oauth2) return Promise.resolve(true);
  if (document.querySelector('script[data-google-gsi]')) return Promise.resolve(false);

  return new Promise((resolve) => {
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.setAttribute('data-google-gsi', 'true');
    script.onload = () => resolve(Boolean(window.google?.accounts?.oauth2));
    script.onerror = () => resolve(false);
    document.head.appendChild(script);
  });
}

export async function initializeGoogleAuth(onToken) {
  const ready = await loadGoogleScript();
  if (!ready || !window.google?.accounts?.oauth2) return false;

  if (!tokenClient) {
    tokenClient = window.google.accounts.oauth2.initTokenClient({
      client_id: GOOGLE_CLIENT_ID,
      scope: 'openid profile email',
      callback: (response) => {
        if (response.error) {
          console.error('Google auth error', response);
          return;
        }
        onToken?.(response.access_token);
      },
    });
  }

  return true;
}

export async function signInWithGoogle(onToken) {
  const ready = await initializeGoogleAuth(onToken);
  if (!ready || !tokenClient) return false;
  tokenClient.requestAccessToken();
  return true;
}
