import {inject, NgModule} from '@angular/core';
import {CanActivateFn, Router, RouterModule, Routes} from '@angular/router';
import {SmartAuthService, withSmartHandlerRoutes} from 'ng-smart-on-fhir';
import {HomeComponent} from './home/home.component';
import {StartComponent} from './start/start.component';
import {StoryComponent} from './story/story.component';
import {ResumeComponent} from './start/resume.component';
import {SignInComponent} from './start/sign-in.component';

/**
 * Before the login guard of ng-smart-on-fhir (withSmartHandlerRoutes): without a saved session, remember the page asked
 * for, so that ResumeComponent opens it after the login (e.g. a story link), and explain the login first (SignInComponent)
 */
const rememberTarget: CanActivateFn = (route, state) => {
  // read the saved session without SmartAuthService.restoreSession: that loads it into the service, and the login
  // guard then takes the user for logged in and never starts the SMART client
  let saved = false;
  try {
    saved = !!(sessionStorage.getItem('SMART_APPS_SESSION') || localStorage.getItem('SMART_APPS_SESSION'));
  } catch { /* storage unavailable */ }
  // also with a saved session: if it has ended, the login guard sends to /login (toSignIn), which comes back here
  ResumeComponent.remember(state.url);
  if (!saved) {
    return inject(Router).createUrlTree(['/sign-in']);
  }
  return true;
};

/**
 * /login (where ng-smart-on-fhir's login guard sends when the saved session cannot be restored, e.g. after the login
 * expired) is the sign-in page with the test account, not the library's login page: drop the ended session first
 * (clearSession keeps the demonstrator's own data, keepOnLogout: STAGE_DEMONSTRATOR_*, e.g. the page to open after
 * the login)
 */
const toSignIn: CanActivateFn = () => {
  // clearSession is not public in ng-smart-on-fhir 1.3.1
  (<any>inject(SmartAuthService)).clearSession();
  return inject(Router).createUrlTree(['/sign-in']);
};

const routes: Routes = [
  // public: the storyboard patients and their stories
  {path: '', component: HomeComponent, pathMatch: 'full'},
  // after the login: back to the page that asked for it
  {path: 'resume', component: ResumeComponent},
  // before the login: the test practitioner account, and the login button
  {path: 'sign-in', component: SignInComponent},
  // before the login route of withSmartHandlerRoutes (the first matching route is taken)
  {path: 'login', canActivate: [toSignIn], component: SignInComponent},
  ...withSmartHandlerRoutes([
    // copy a storyboard patient (or reuse this browser's copy) and open its story
    {path: 'start/:storyId', component: StartComponent, canActivate: [rememberTarget]},
    // the story of a patient copy, with the risk-prediction app
    {path: 'story/:patientId', component: StoryComponent, canActivate: [rememberTarget]}
  ], '/resume', 'client', true, false),
  {path: '**', redirectTo: ''}
];

@NgModule({
  imports: [RouterModule.forRoot(routes)],
  exports: [RouterModule]
})
export class AppRoutingModule {}
