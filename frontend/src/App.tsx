import { useEffect } from 'react';
import type { FormEvent } from 'react';
import {
  Link,
  NavLink,
  Navigate,
  Outlet,
  Route,
  Routes,
  useNavigate,
} from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, apiRequest } from './lib/api';
import { translations } from './lib/i18n';
import { domainText } from './lib/domain-i18n';
import { useAuthStore } from './stores/auth-store';
import type { Language } from './stores/auth-store';
import {
  CategoriesPage,
  IngredientsPage,
  InventoryCountsPage,
  OpeningStockPage,
  ProductsPage,
  PurchasesPage,
  RecipesPage,
  ReturnsPage,
  StockHistoryPage,
  WriteOffsPage,
} from './features/domain/DomainPages';
import { OrdersHistoryPage } from './features/pos/OrdersHistoryPage';
import { POSPage } from './features/pos/POSPage';
import './App.css';

interface User {
  id: string;
  email: string;
  name: string;
  role: 'ADMIN' | 'CASHIER';
}

interface LoginResponse {
  user: User;
}

interface LoginCredentials {
  email: string;
  password: string;
}

function LoginPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const language = useAuthStore((state) => state.language);
  const setUser = useAuthStore((state) => state.setUser);
  const t = translations[language];
  const login = useMutation({
    mutationFn: (credentials: LoginCredentials) =>
      apiRequest<LoginResponse>('/auth/login', {
        method: 'POST',
        body: JSON.stringify(credentials),
      }),
    onSuccess: ({ user }) => {
      setUser(user);
      queryClient.setQueryData(['auth', 'me'], user);
      navigate('/', { replace: true });
    },
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    login.mutate({
      email: String(formData.get('email')),
      password: String(formData.get('password')),
    });
  }

  return (
    <main className="login-shell">
      <section className="login-card">
        <div className="brand-mark" aria-hidden="true">H</div>
        <p className="eyebrow">HOTDOGCHI POS</p>
        <h1>{t.loginTitle}</h1>
        <p className="muted">{t.loginSubtitle}</p>
        <form className="login-form" onSubmit={submit}>
          <label htmlFor="email">{t.email}</label>
          <input
            id="email"
            name="email"
            type="email"
            autoComplete="username"
            required
            maxLength={254}
          />
          <label htmlFor="password">{t.password}</label>
          <input
            id="password"
            name="password"
            type="password"
            autoComplete="current-password"
            required
            maxLength={128}
          />
          {login.error && (
            <p className="form-error" role="alert">
              {login.error.message}
            </p>
          )}
          <button className="primary-button" type="submit" disabled={login.isPending}>
            {login.isPending ? t.signingIn : t.signIn}
          </button>
        </form>
        <LanguageThemeControls />
      </section>
    </main>
  );
}

function LanguageThemeControls() {
  const language = useAuthStore((state) => state.language);
  const theme = useAuthStore((state) => state.theme);
  const setLanguage = useAuthStore((state) => state.setLanguage);
  const toggleTheme = useAuthStore((state) => state.toggleTheme);
  const t = translations[language];

  return (
    <div className="preferences">
      <label className="sr-only" htmlFor="language">{t.language}</label>
      <select
        id="language"
        value={language}
        onChange={(event) => setLanguage(event.target.value as Language)}
      >
        <option value="uz">O'zbekcha</option>
        <option value="ru">Русский</option>
      </select>
      <button className="text-button" type="button" onClick={toggleTheme}>
        {theme === 'light' ? t.darkMode : t.lightMode}
      </button>
    </div>
  );
}

function LoadingState() {
  const language = useAuthStore((state) => state.language);
  return (
    <main className="loading-shell" role="status">
      {translations[language].loading}
    </main>
  );
}

function DashboardPage() {
  const language = useAuthStore((state) => state.language);
  const t = translations[language];
  return (
    <>
      <p className="eyebrow">{t.stageOne}</p>
      <h1>{t.dashboard}</h1>
      <section className="welcome-panel">
        <div className="welcome-copy">
          <h2>{t.foundationTitle}</h2>
          <p>{t.foundationDescription}</p>
        </div>
        <div className="welcome-badge" aria-hidden="true">✓</div>
      </section>
      <section className="info-card">
        <div className="info-icon" aria-hidden="true">⌘</div>
        <div>
          <h3>{t.noBusinessDataTitle}</h3>
          <p>{t.noBusinessDataDescription}</p>
        </div>
      </section>
    </>
  );
}

function WorkspaceLayout({ user }: { user: User }) {
  const language = useAuthStore((state) => state.language);
  const theme = useAuthStore((state) => state.theme);
  const toggleTheme = useAuthStore((state) => state.toggleTheme);
  const setLanguage = useAuthStore((state) => state.setLanguage);
  const clearUser = useAuthStore((state) => state.clearUser);
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const t = translations[language];
  const labels = domainText[language];
  function finishLogout() {
    clearUser();
    queryClient.setQueryData<User | null>(['auth', 'me'], null);
    navigate('/login', { replace: true });
  }

  const logout = useMutation({
    mutationFn: () => apiRequest('/auth/logout', { method: 'POST' }),
    onSuccess: finishLogout,
    onError: (error) => {
      if (error instanceof ApiError && error.status === 401) {
        finishLogout();
      }
    },
  });

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <Link className="sidebar-brand" to="/">
          <span className="brand-mark small" aria-hidden="true">H</span>
          <span>Hotdogchi</span>
        </Link>
        <nav aria-label={t.navigation}>
          {[
            ['/', labels.dashboard],
            ['/pos', labels.pos],
            ['/orders', labels.orderHistory],
            ['/categories', labels.categories],
            ['/products', labels.products],
            ['/ingredients', labels.ingredients],
            ['/recipes', labels.recipes],
            ['/purchases', labels.purchases],
            ['/opening-stock', labels.openingStock],
            ['/inventory-counts', labels.inventoryCounts],
            ['/write-offs', labels.writeOffs],
            ['/returns', labels.returns],
            ['/stock-history', labels.stockHistory],
          ].map(([to, label]) => (
            <NavLink
              key={to}
              className={({ isActive }) =>
                `nav-link${isActive ? ' active' : ''}`
              }
              to={to}
              end={to === '/'}
            >
              <span aria-hidden="true">▦</span>
              {label}
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-footer">
          <span className="status-dot" />
          {t.foundationStatus}
        </div>
      </aside>
      <main className="main-panel">
        <header className="topbar">
          <div>
            <p className="eyebrow">{labels.workspace}</p>
            <strong>{user.name}</strong>
          </div>
          <div className="topbar-actions">
            <label className="sr-only" htmlFor="dashboard-language">{t.language}</label>
            <select
              id="dashboard-language"
              value={language}
              onChange={(event) => setLanguage(event.target.value as Language)}
            >
              <option value="uz">UZ</option>
              <option value="ru">RU</option>
            </select>
            <button className="icon-button" type="button" onClick={toggleTheme} aria-label={t.toggleTheme}>
              {theme === 'light' ? '☾' : '☀'}
            </button>
            <div className="user-chip">
              <span className="avatar">{user.name.slice(0, 1).toUpperCase()}</span>
              <span className="user-identity">
                <strong>{user.name}</strong>
                <small>{user.role}</small>
              </span>
            </div>
            <button
              className="text-button"
              type="button"
              onClick={() => logout.mutate()}
              disabled={logout.isPending}
            >
              {t.signOut}
            </button>
          </div>
          {logout.error && (
            <p className="form-error" role="alert">
              {logout.error.message}
            </p>
          )}
        </header>
        <Outlet />
      </main>
    </div>
  );
}

export default function App() {
  const setUser = useAuthStore((state) => state.setUser);
  const clearUser = useAuthStore((state) => state.clearUser);
  const theme = useAuthStore((state) => state.theme);
  const language = useAuthStore((state) => state.language);
  const session = useQuery<User | null>({
    queryKey: ['auth', 'me'],
    queryFn: async () => {
      try {
        return await apiRequest<User>('/auth/me');
      } catch (error) {
        const cachedUser = useAuthStore.getState().user;
        if (!navigator.onLine && error instanceof TypeError && cachedUser) {
          return cachedUser;
        }
        throw error;
      }
    },
    retry: false,
    staleTime: 30_000,
  });

  useEffect(() => {
    if (session.data) {
      setUser(session.data);
    } else if (session.isError) {
      clearUser();
    }
  }, [session.data, session.isError, setUser, clearUser]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
  }, [theme]);

  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  if (session.isPending) {
    return <LoadingState />;
  }

  return (
    <Routes>
      <Route
        path="/login"
        element={session.data ? <Navigate to="/" replace /> : <LoginPage />}
      />
      <Route
        path="/"
        element={
          session.data ? (
            <WorkspaceLayout user={session.data} />
          ) : (
            <Navigate to="/login" replace />
          )
        }
      >
        <Route index element={<DashboardPage />} />
        <Route path="pos" element={<POSPage />} />
        <Route path="orders" element={<OrdersHistoryPage />} />
        <Route path="categories" element={<CategoriesPage />} />
        <Route path="products" element={<ProductsPage />} />
        <Route path="ingredients" element={<IngredientsPage />} />
        <Route path="recipes" element={<RecipesPage />} />
        <Route path="purchases" element={<PurchasesPage />} />
        <Route path="opening-stock" element={<OpeningStockPage />} />
        <Route path="inventory-counts" element={<InventoryCountsPage />} />
        <Route path="write-offs" element={<WriteOffsPage />} />
        <Route path="returns" element={<ReturnsPage />} />
        <Route path="stock-history" element={<StockHistoryPage />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
