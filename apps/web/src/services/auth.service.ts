import type { AuthenticatedUser } from '@sac/shared-types';
import { http, setCsrfToken } from './http';

export interface LoginPayload {
  email: string;
  password: string;
  residentialId?: string;
}

export interface AuthResponse {
  user: AuthenticatedUser;
  csrfToken?: string;
}

export const authService = {
  async login(payload: LoginPayload): Promise<AuthenticatedUser> {
    const { data } = await http.post<AuthResponse>('/auth/login', payload);
    if (data.csrfToken) setCsrfToken(data.csrfToken);
    return data.user;
  },

  async logout(): Promise<void> {
    try {
      await http.post('/auth/logout');
    } finally {
      setCsrfToken(null);
    }
  },

  async me(): Promise<AuthenticatedUser> {
    const { data } = await http.get<AuthResponse>('/auth/me');
    if (data.csrfToken) setCsrfToken(data.csrfToken);
    return data.user;
  },

  async switchResidential(residentialId: string): Promise<AuthenticatedUser> {
    const { data } = await http.post<AuthResponse>('/auth/switch-residential', { residentialId });
    if (data.csrfToken) setCsrfToken(data.csrfToken);
    return data.user;
  },

  async forgotPassword(email: string): Promise<{ message: string }> {
    const { data } = await http.post<{ message: string }>('/auth/forgot-password', { email });
    return data;
  },

  async updateProfile(payload: {
    firstName?: string;
    lastName?: string;
    phone?: string;
  }): Promise<AuthenticatedUser> {
    const { data } = await http.patch<{ user: AuthenticatedUser }>('/auth/profile', payload);
    return data.user;
  },

  async changePassword(payload: {
    currentPassword: string;
    newPassword: string;
  }): Promise<{ message: string }> {
    const { data } = await http.patch<{ message: string }>('/auth/change-password', payload);
    return data;
  },
};
