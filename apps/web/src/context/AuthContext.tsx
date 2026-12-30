import React, { createContext, useContext, useState, useEffect } from 'react';
import { REALTIME_URL } from '../services/socket';

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  institution: string;
  department: string;
  subjects?: string[];
  role: 'teacher' | 'admin';
  aiEnabled?: boolean;
  aiRequestStatus?: 'none' | 'pending' | 'approved' | 'declined';
  aiRequestedAt?: string | null;
  avatarInitials: string;
}

export interface VerifyOtpResult {
  verified: boolean;
  user?: UserProfile;
  verificationToken?: string;
}

export class AuthApiError extends Error {
  code?: string;
  retryAfter?: number;
  remainingAttempts?: number;

  constructor(message: string, code?: string, retryAfter?: number, remainingAttempts?: number) {
    super(message);
    this.name = 'AuthApiError';
    this.code = code;
    this.retryAfter = retryAfter;
    this.remainingAttempts = remainingAttempts;
  }
}

export interface AuthSecurityPayload {
  turnstileToken?: string | null;
  website?: string;
}

export interface AuthContextType {
  user: UserProfile | null;
  isAuthenticated: boolean;
  login: (email: string, password?: string, security?: AuthSecurityPayload) => Promise<boolean>;
  sendOtp: (
    email: string,
    purpose: 'login' | 'register',
    name?: string,
    security?: AuthSecurityPayload
  ) => Promise<{ success: boolean; code: string }>;
  verifyOtp: (email: string, code: string, purpose: 'login' | 'register') => Promise<VerifyOtpResult>;
  pendingOtpCode: string | null;
  register: (
    data: Omit<UserProfile, 'id' | 'role' | 'avatarInitials'> & {
      password?: string;
      verificationToken?: string;
      website?: string;
    }
  ) => Promise<boolean>;
  updateUser: (updatedUser: UserProfile, token?: string) => void;
  logout: () => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const AUTH_STORAGE_KEY = 'alix_auth_teacher';
const AUTH_TOKEN_KEY = 'alix_auth_token';

async function safeParseJson(res: Response): Promise<any> {
  const text = await res.text();
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    throw new AuthApiError(
      res.status >= 500
        ? 'Server is starting up or temporarily unavailable. Please try again in a few seconds.'
        : `Unexpected server response (HTTP ${res.status}). Please refresh and try again.`
    );
  }
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<UserProfile | null>(() => {
    try {
      const stored = localStorage.getItem(AUTH_STORAGE_KEY);
      return stored ? JSON.parse(stored) : null;
    } catch {
      return null;
    }
  });

  const [pendingOtpCode] = useState<string | null>(null);

  const logout = () => {
    setUser(null);
    localStorage.removeItem(AUTH_STORAGE_KEY);
    localStorage.removeItem(AUTH_TOKEN_KEY);
  };

  // Sync profile state with server on mount and auto-clear stale/revoked tokens
  useEffect(() => {
    const token = localStorage.getItem(AUTH_TOKEN_KEY);
    if (!token) {
      // Clear orphaned user profile if JWT token is missing
      if (localStorage.getItem(AUTH_STORAGE_KEY)) {
        logout();
      }
      return;
    }

    fetch(`${REALTIME_URL}/api/auth/me`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then(async (r) => {
        if (r.status === 401 || r.status === 404) {
          logout();
          return;
        }
        const d = await r.json();
        if (d.success && d.user) {
          setUser(d.user);
          localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(d.user));
        }
      })
      .catch(() => {
        // Keep existing cached session while offline/restarting
      });
  }, []);

  const login = async (
    email: string,
    password?: string,
    security?: AuthSecurityPayload
  ): Promise<boolean> => {
    const cleanEmail = email.toLowerCase().trim();
    const res = await fetch(`${REALTIME_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: cleanEmail,
        password,
        turnstileToken: security?.turnstileToken || undefined,
        website: security?.website || '',
      }),
    });

    const data = await safeParseJson(res);
    if (res.ok && data.user) {
      setUser(data.user);
      localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(data.user));
      if (data.token) localStorage.setItem(AUTH_TOKEN_KEY, data.token);
      return true;
    }

    throw new AuthApiError(
      data.error || 'Invalid email or password.',
      data.code,
      data.retryAfter,
      data.remainingAttempts
    );
  };

  /**
   * Dispatches a 6-digit confirmation code via Google Apps Script Webhook.
   * Enforces purpose ('login' requires existing account; 'register' requires unregistered email).
   */
  const sendOtp = async (
    email: string,
    purpose: 'login' | 'register',
    name?: string,
    security?: AuthSecurityPayload
  ): Promise<{ success: boolean; code: string }> => {
    const cleanEmail = email.toLowerCase().trim();
    const res = await fetch(`${REALTIME_URL}/api/auth/send-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: cleanEmail,
        purpose,
        name,
        turnstileToken: security?.turnstileToken || undefined,
        website: security?.website || '',
      }),
    });

    const data = await safeParseJson(res);
    if (res.ok && data.success) {
      return { success: true, code: '' };
    }

    throw new AuthApiError(data.error || 'Failed to dispatch verification code.', data.code, data.retryAfter);
  };

  /**
   * Validates the 6-digit OTP code against the server database.
   */
  const verifyOtp = async (
    email: string,
    code: string,
    purpose: 'login' | 'register'
  ): Promise<VerifyOtpResult> => {
    const cleanEmail = email.toLowerCase().trim();
    const cleanCode = code.trim();

    const res = await fetch(`${REALTIME_URL}/api/auth/verify-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: cleanEmail, code: cleanCode, purpose }),
    });

    const data = await safeParseJson(res);
    if (!res.ok) {
      throw new AuthApiError(data.error || 'Invalid or expired confirmation code.', data.code);
    }

    if (data.verified) {
      if (data.user) {
        setUser(data.user);
        localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(data.user));
        if (data.token) localStorage.setItem(AUTH_TOKEN_KEY, data.token);
      }
      return { verified: true, user: data.user, verificationToken: data.verificationToken };
    }

    throw new AuthApiError(data.error || 'Invalid code.', data.code);
  };

  const register = async (
    data: Omit<UserProfile, 'id' | 'role' | 'avatarInitials'> & {
      password?: string;
      verificationToken?: string;
      website?: string;
    }
  ): Promise<boolean> => {
    const res = await fetch(`${REALTIME_URL}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...data,
        email: data.email.toLowerCase().trim(),
      }),
    });

    const resData = await safeParseJson(res);
    if (res.ok && resData.user) {
      setUser(resData.user);
      localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(resData.user));
      if (resData.token) localStorage.setItem(AUTH_TOKEN_KEY, resData.token);
      return true;
    }

    throw new AuthApiError(resData.error || 'Registration failed.', resData.code, resData.retryAfter);
  };

  const updateUser = (updatedUser: UserProfile, token?: string) => {
    setUser(updatedUser);
    localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(updatedUser));
    if (token) localStorage.setItem(AUTH_TOKEN_KEY, token);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        isAuthenticated: !!user,
        login,
        sendOtp,
        verifyOtp,
        pendingOtpCode,
        register,
        updateUser,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = (): AuthContextType => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};

export default AuthContext;
