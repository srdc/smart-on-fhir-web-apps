import {TestBed, fakeAsync, tick} from '@angular/core/testing';
import {HttpClientTestingModule, HttpTestingController} from '@angular/common/http/testing';
import {Router} from '@angular/router';
import {StudyAuthService} from './study-auth.service';

function tokenExpiringIn(seconds: number): string {
  const payload = btoa(JSON.stringify({exp: Math.floor(Date.now() / 1000) + seconds}))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `header.${payload}.signature`;
}

describe('StudyAuthService session expiry', () => {
  let router: jasmine.SpyObj<Router>;

  beforeEach(() => {
    sessionStorage.clear();
    router = jasmine.createSpyObj('Router', ['navigate'], {url: '/study/cases/A1'});
    router.navigate.and.resolveTo(true);
    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule],
      providers: [{provide: Router, useValue: router}]
    });
  });

  afterEach(() => sessionStorage.clear());

  function login(service: StudyAuthService, token: string): void {
    service.login('P001', '123456').subscribe();
    TestBed.inject(HttpTestingController).expectOne(() => true)
      .flush({accessToken: token, tokenType: 'bearer', participantId: 'P001'});
  }

  it('redirects to login with reason=expired when the token expires', fakeAsync(() => {
    const service = TestBed.inject(StudyAuthService);
    login(service, tokenExpiringIn(60));
    expect(service.isAuthenticated).toBeTrue();

    tick(61_000);

    expect(service.isAuthenticated).toBeFalse();
    expect(sessionStorage.getItem('study_access_token')).toBeNull();
    expect(router.navigate).toHaveBeenCalledWith(['/study/login'], {
      queryParams: {reason: 'expired'},
      replaceUrl: true
    });
  }));

  it('redirects when an expired token is read before the timer fires', () => {
    const service = TestBed.inject(StudyAuthService);
    login(service, tokenExpiringIn(-1));

    expect(service.participantId).toBeNull();
    expect(router.navigate).toHaveBeenCalledWith(['/study/login'], jasmine.objectContaining({
      queryParams: {reason: 'expired'}
    }));
  });

  it('does not redirect after an explicit logout', fakeAsync(() => {
    const service = TestBed.inject(StudyAuthService);
    login(service, tokenExpiringIn(60));
    service.logout();

    tick(61_000);

    expect(router.navigate).not.toHaveBeenCalled();
  }));
});
