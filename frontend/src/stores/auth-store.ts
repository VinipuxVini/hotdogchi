import { create } from 'zustand';

export type Language = 'uz' | 'ru';
export type Theme = 'light' | 'dark';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: 'ADMIN' | 'CASHIER';
}

const OFFLINE_USER_KEY = 'hotdogchi-offline-user';

function storedUser(): AuthUser | null {
  const value = localStorage.getItem(OFFLINE_USER_KEY);
  if (!value) return null;
  try {
    const user: unknown = JSON.parse(value);
    if (
      user !== null &&
      typeof user === 'object' &&
      'id' in user &&
      typeof user.id === 'string' &&
      'email' in user &&
      typeof user.email === 'string' &&
      'name' in user &&
      typeof user.name === 'string' &&
      'role' in user &&
      (user.role === 'ADMIN' || user.role === 'CASHIER')
    ) {
      return {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
      };
    }
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
  }
  localStorage.removeItem(OFFLINE_USER_KEY);
  return null;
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
  user: storedUser(),
  language: storedLanguage(),
  theme: storedTheme(),
  setUser: (user) => {
    localStorage.setItem(OFFLINE_USER_KEY, JSON.stringify(user));
    set({ user });
  },
  clearUser: () => {
    localStorage.removeItem(OFFLINE_USER_KEY);
    set({ user: null });
  },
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
