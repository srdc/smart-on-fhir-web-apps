import {Injectable} from '@angular/core';
import {BehaviorSubject} from 'rxjs';
import {environment} from '../../environments/environment';

export type AppMode = 'risk_prediction' | 'study' | null;

@Injectable({providedIn: 'root'})
export class AppModeService {
  private readonly storageKey = 'app_mode';
  // the study-only build has no mode selection: always the Study
  private readonly fixedMode: AppMode = environment.studyOnly ? 'study' : null;
  private readonly modeSubject = new BehaviorSubject<AppMode>(this.read());
  readonly modeChanges = this.modeSubject.asObservable();

  get mode(): AppMode {
    return this.modeSubject.value;
  }

  select(mode: Exclude<AppMode, null>): void {
    if (this.fixedMode) return;
    sessionStorage.setItem(this.storageKey, mode);
    this.modeSubject.next(mode);
  }

  clear(): void {
    if (this.fixedMode) return;
    sessionStorage.removeItem(this.storageKey);
    this.modeSubject.next(null);
  }

  private read(): AppMode {
    if (this.fixedMode) return this.fixedMode;
    const stored = sessionStorage.getItem(this.storageKey);
    return stored === 'risk_prediction' || stored === 'study' ? stored : null;
  }
}
