import { request } from './client';
import {
  AuthMeResponse,
  LoginRequest,
  LoginResponse,
  LogoutRequest,
  RefreshRequest,
  RefreshResponse,
  RegisterAccountRequest,
  ResendEmailRequest,
  VerifyEmailRequest,
} from './types';

export const authApi = {
  me(): Promise<AuthMeResponse> {
    return request<AuthMeResponse>('/api/auth/me', {
      method: 'GET',
    });
  },
  register(data: RegisterAccountRequest): Promise<void> {
    return request<void>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        username: data.username.trim(),
        displayName: data.displayName.trim(),
        email: data.email.toLowerCase().trim(),
        password: data.password,
      }),
    });
  },

  verifyEmail(data: VerifyEmailRequest): Promise<void> {
    return request<void>('/api/auth/verify', {
      method: 'POST',
      body: JSON.stringify({
        email: data.email.toLowerCase().trim(),
        emailCode: data.emailCode.trim(),
      }),
    });
  },

  resendEmail(data: ResendEmailRequest): Promise<void> {
    return request<void>('/api/auth/resend', {
      method: 'POST',
      body: JSON.stringify({ email: data.email.toLowerCase().trim() }),
    });
  },

  login(data: LoginRequest): Promise<LoginResponse> {
    return request<LoginResponse>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        email: data.email.toLowerCase().trim(),
        password: data.password,
      }),
    });
  },

  refresh(data: RefreshRequest): Promise<RefreshResponse> {
    return request<RefreshResponse>('/api/auth/refresh', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  logout(data: LogoutRequest): Promise<void> {
    return request<void>('/api/auth/logout', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },
};
