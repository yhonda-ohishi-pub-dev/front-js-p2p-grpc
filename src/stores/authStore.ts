import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { AuthClient } from 'cf-wbrtc-auth';

const AUTH_URL = import.meta.env.VITE_AUTH_URL || 'https://cf-wbrtc-auth.m-tama-ramu.workers.dev';

// Create AuthClient singleton
export const authClient = new AuthClient({
  authServerUrl: AUTH_URL,
  storage: 'localStorage',
});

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
