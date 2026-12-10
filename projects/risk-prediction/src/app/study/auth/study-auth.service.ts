import {HttpClient} from '@angular/common/http';
import {Injectable, NgZone, OnDestroy} from '@angular/core';
import {Router} from '@angular/router';
import {BehaviorSubject, Observable} from 'rxjs';
import {distinctUntilChanged, map, tap} from 'rxjs/operators';
import {environment} from '../../../environments/environment';

interface StudyLoginResponse {
  accessToken: string;
  tokenType: 'bearer';
  participantId: string;
}

@Injectable({providedIn: 'root'})
export class StudyAuthService implements OnDestroy {
  private readonly tokenKey = 'study_access_token';
  private readonly participantKey = 'study_participant_id';
  private readonly loginUrl = `${environment.studyApiBaseUrl.replace(/\/$/, '')}/study/auth/login`;
  private readonly authState = new BehaviorSubject<StudyLoginResponse | null>(this.readStoredSession());
  readonly isAuthenticated$ = this.authState.pipe(
    map(state => state !== null),
    distinctUntilChanged()
  );

  private expiryTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(private http: HttpClient, private router: Router, private zone: NgZone) {
    this.scheduleExpiry(this.authState.value?.accessToken ?? null);
  }

  ngOnDestroy(): void {
    this.clearExpiryTimer();
  }

  login(participantId: string, pin: string): Observable<StudyLoginResponse> {
    return this.http.post<StudyLoginResponse>(this.loginUrl, {
      participantId: participantId.trim(),
      pin
    }).pipe(tap(response => {
      sessionStorage.setItem(this.tokenKey, response.accessToken);
      sessionStorage.setItem(this.participantKey, response.participantId);
      this.authState.next(response);
      this.scheduleExpiry(response.accessToken);
    }));
  }

  logout(): void {
    this.clearExpiryTimer();
    sessionStorage.removeItem(this.tokenKey);
    sessionStorage.removeItem(this.participantKey);
    this.authState.next(null);
  }

  /**
   * Ends an expired participant session and sends the participant to the login page.
   * Answers are saved as drafts, so after signing in again the backend resumes the
   * participant where they stopped.
   */
  expireSession(): void {
    this.logout();
    if (this.router.url.startsWith('/study/login')) {
      return;
    }
    void this.zone.run(() => this.router.navigate(['/study/login'], {
      queryParams: {reason: 'expired'},
      replaceUrl: true
    }));
  }

  get accessToken(): string | null {
    const token = this.authState.value?.accessToken ?? null;
    if (!token) {
      return null;
    }
    if (this.isExpired(token)) {
      this.expireSession();
      return null;
    }
    return token;
  }

  get participantId(): string | null {
    return this.accessToken ? this.authState.value?.participantId ?? null : null;
  }

  get isAuthenticated(): boolean {
    return this.authState.value !== null && !!this.accessToken;
  }

  private readStoredSession(): StudyLoginResponse | null {
    const accessToken = sessionStorage.getItem(this.tokenKey);
    const participantId = sessionStorage.getItem(this.participantKey);
    if (!accessToken || !participantId || this.isExpired(accessToken)) {
      sessionStorage.removeItem(this.tokenKey);
      sessionStorage.removeItem(this.participantKey);
      return null;
    }
    return {accessToken, participantId, tokenType: 'bearer'};
  }

  /** Redirects to the login page as soon as the token expires, not only on the next request. */
  private scheduleExpiry(token: string | null): void {
    this.clearExpiryTimer();
    const expiresAt = token ? this.expiresAt(token) : null;
    if (expiresAt === null) {
      return;
    }
    // setTimeout holds a 32-bit delay; a longer wait is split and rescheduled.
    const delay = Math.min(Math.max(expiresAt - Date.now(), 0), 2_147_483_647);
    this.zone.runOutsideAngular(() => {
      this.expiryTimer = setTimeout(() => {
        this.expiryTimer = null;
        if (this.authState.value?.accessToken !== token) {
          return;
        }
        if (this.isExpired(token)) {
          this.expireSession();
        } else {
          this.scheduleExpiry(token);
        }
      }, delay);
    });
  }

  private clearExpiryTimer(): void {
    if (this.expiryTimer !== null) {
      clearTimeout(this.expiryTimer);
      this.expiryTimer = null;
    }
  }

  private expiresAt(token: string): number | null {
    try {
      const normalized = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
      const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=');
      const payload = JSON.parse(atob(padded));
      return typeof payload.exp === 'number' ? payload.exp * 1000 : null;
    } catch {
      return null;
    }
  }

  private isExpired(token: string): boolean {
    const expiresAt = this.expiresAt(token);
    return expiresAt === null || expiresAt <= Date.now();
  }

}
