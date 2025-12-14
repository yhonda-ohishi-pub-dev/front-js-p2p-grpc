import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { AuthClient } from 'cf-wbrtc-auth';

const AUTH_URL = import.meta.env.VITE_AUTH_URL || 'https://cf-wbrtc-auth.m-tama-ramu.workers.dev';

// Lazy initialization of AuthClient singleton
let _authClient: AuthClient | null = null;
let _instanceId = 0;

export function getAuthClient(): AuthClient {
  if (!_authClient) {
    _instanceId++;
    console.log('[AuthClient] Creating new instance #' + _instanceId);
    _authClient = new AuthClient({
      authServerUrl: AUTH_URL,
      storage: 'localStorage',
    });
  }
  console.log('[AuthClient] getAuthClient returning instance #' + _instanceId);
  return _authClient;
}

// For backward compatibility - getter that lazily initializes
export const authClient = {
  get instance() {
    return getAuthClient();
  },
  login: () => getAuthClient().login(),
  logout: () => getAuthClient().logout(),
  handleCallback: async () => {
    console.log('[AuthClient] handleCallback called');
    console.log('[AuthClient] localStorage before:', localStorage.getItem('cf_wbrtc_auth_token'));
    const result = await getAuthClient().handleCallback();
    console.log('[AuthClient] handleCallback result:', result);
    console.log('[AuthClient] localStorage after:', localStorage.getItem('cf_wbrtc_auth_token'));
    return result;
  },
  verifyToken: async () => {
    console.log('[AuthClient] verifyToken called');
    console.log('[AuthClient] localStorage token:', localStorage.getItem('cf_wbrtc_auth_token'));
    const result = await getAuthClient().verifyToken();
    console.log('[AuthClient] verifyToken result:', result);
    return result;
  },
  isLoggedIn: () => {
    const result = getAuthClient().isLoggedIn();
    console.log('[AuthClient] isLoggedIn:', result);
    return result;
  },
  getWebSocketUrl: () => getAuthClient().getWebSocketUrl(),
};

interface User {
  id: string;
  email: string;
  displayName: string;
}

interface AuthState {
  isAuthenticated: boolean;
  user: User | null;
  isReady: boolean;

  // Actions
  login: (user: User) => void;
  logout: () => void;
  setReady: (ready: boolean) => void;
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      isAuthenticated: false,
      user: null,
      isReady: false,

      login: (user) => set({ isAuthenticated: true, user }),

      logout: () => {
        authClient.logout();
        set({ isAuthenticated: false, user: null });
      },

      setReady: (ready) => set({ isReady: ready }),
    }),
    {
      name: 'auth-storage',
      partialize: (state) => ({
        isAuthenticated: state.isAuthenticated,
        user: state.user,
      }),
    }
  )
);
