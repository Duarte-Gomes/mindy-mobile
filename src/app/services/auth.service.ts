import { Injectable, inject, signal } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { environment } from '../../environments/environment';

const TOKEN_KEY = 'mindy.token';
export const LOGIN_PATH = '/entrar';

function readToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

/**
 * Login to the Mindy API. The token from the login is kept on the phone and sent with every request
 * ("Authorization: Bearer <token>"); when the API says the session ended (401), the app goes to the
 * login screen.
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly router = inject(Router);
  readonly token = signal<string | null>(readToken());

  private setToken(token: string | null): void {
    this.token.set(token);
    try {
      if (token) localStorage.setItem(TOKEN_KEY, token);
      else localStorage.removeItem(TOKEN_KEY);
    } catch {
      // Without storage the session lasts only while the app is open
    }
  }

  /** fetch with the session's token; a 401 ends the session here and opens the login screen */
  async fetch(input: string, init: RequestInit = {}): Promise<Response> {
    const headers = new Headers(init.headers);
    const token = this.token();
    if (token) headers.set('Authorization', `Bearer ${token}`);
    const res = await fetch(input, { ...init, headers });
    if (res.status === 401) {
      this.setToken(null);
      void this.router.navigateByUrl(LOGIN_PATH, { replaceUrl: true });
    }
    return res;
  }

  /** Logs in; throws with the API's message (wrong password, too many attempts…) */
  async login(email: string, password: string): Promise<void> {
    const res = await fetch(`${environment.apiUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
      signal: AbortSignal.timeout(20000),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `A API respondeu ${res.status}`);
    this.setToken(data.token);
  }

  /** Ends the session in the API and on the phone, and opens the login screen */
  async logout(): Promise<void> {
    try {
      await this.fetch(`${environment.apiUrl}/auth/logout`, { method: 'POST', signal: AbortSignal.timeout(10000) });
    } catch {
      // Offline: the session is forgotten here anyway
    }
    this.setToken(null);
    await this.router.navigateByUrl(LOGIN_PATH, { replaceUrl: true });
  }
}

/** Screens need a session: without one the login screen opens */
export const authGuard: CanActivateFn = () =>
  inject(AuthService).token() ? true : inject(Router).createUrlTree([LOGIN_PATH]);
