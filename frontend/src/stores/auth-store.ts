import { create } from 'zustand';

export type Language = 'uz' | 'ru';
export type Theme = 'light' | 'dark';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: 'ADMIN' | 'CASHIER';
}

interface AuthState {
  user: AuthUser | null;
  language: Language;
  theme: Theme;
  setUser: (user: AuthUser) => void;
  clearUser: () => void;
  setLanguage: (language: Language) => void;
  toggleTheme: () => void;
}

function storedLanguage(): Language {
  return localStorage.getItem('hotdogchi-language') === 'ru' ? 'ru' : 'uz';
}

function storedTheme(): Theme {
  return localStorage.getItem('hotdogchi-theme') === 'dark' ? 'dark' : 'light';
}

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  language: storedLanguage(),
  theme: storedTheme(),
  setUser: (user) => set({ user }),
  clearUser: () => set({ user: null }),
  setLanguage: (language) => {
    localStorage.setItem('hotdogchi-language', language);
    set({ language });
  },
  toggleTheme: () => {
    const theme = get().theme === 'light' ? 'dark' : 'light';
    localStorage.setItem('hotdogchi-theme', theme);
    set({ theme });
  },
}));
