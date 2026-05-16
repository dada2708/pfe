import { createContext, useContext, useEffect, useState } from 'react';
import { useRouter } from 'next/router';

const AuthCtx = createContext({ user: null, loading: true, login: async () => {}, register: async () => {}, signOut: async () => {}, updateUser: () => {} });
const STORAGE_KEY = 'lumenUser';
const LEGACY_STORAGE_KEY = 'mockUser';

async function authCall(action, args) {
  const res = await fetch('/api/data', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, args }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body.error) throw new Error(body.error?.message || 'Auth failed');
  return body.data;
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const router = useRouter();

  useEffect(() => {
    const saved = localStorage.getItem(STORAGE_KEY) || localStorage.getItem(LEGACY_STORAGE_KEY);
    if (saved) {
      try { setUser(JSON.parse(saved)); } catch {}
      localStorage.setItem(STORAGE_KEY, saved);
      localStorage.removeItem(LEGACY_STORAGE_KEY);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    if (!loading && !user && router.pathname !== '/login' && router.pathname !== '/register') {
      router.replace('/login');
    }
  }, [loading, user, router]);

  const login = async (email, password) => {
    const found = await authCall('login', { email, password });
    setUser(found);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(found));
  };

  const register = async (email, password, name, role = 'student') => {
    await authCall('register', { email, password, name, role });
    throw new Error('Account created. Wait for admin approval.');
  };

  const signOut = async () => {
    setUser(null);
    localStorage.removeItem(STORAGE_KEY);
    localStorage.removeItem(LEGACY_STORAGE_KEY);
    router.push('/login');
  };

  const updateUser = (updates) => {
    setUser(prev => {
      const next = { ...(prev || {}), ...(updates || {}) };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      return next;
    });
  };

  return (
    <AuthCtx.Provider value={{ user, loading, login, register, signOut, updateUser }}>
      {children}
    </AuthCtx.Provider>
  );
}

export const useAuth = () => useContext(AuthCtx);

export function useRequireAuth() {
  const { user, loading } = useAuth();
  const router = useRouter();
  useEffect(() => {
    if (!loading && !user && router.pathname !== '/login') {
      router.replace('/login');
    }
  }, [loading, user, router]);
  return { user, loading };
}

export function getCurrentUser() {
  if (typeof window === 'undefined') return null;
  try {
    const saved = localStorage.getItem(STORAGE_KEY) || localStorage.getItem(LEGACY_STORAGE_KEY);
    return saved ? JSON.parse(saved) : null;
  } catch { return null; }
}

export function getAuthToken() {
  return null;
}

export function ConvexAuthProvider({ children }) {
  return children;
}

export function isAuthenticated() {
  return !!getCurrentUser();
}

export function store() {
  return { getCurrentUser };
}
