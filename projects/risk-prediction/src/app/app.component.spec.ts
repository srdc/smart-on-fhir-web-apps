import { TestBed } from '@angular/core/testing';
import { AppComponent } from './app.component';
import { configureAppTestingModule } from './testing';

describe('AppComponent', () => {
  beforeEach(() => configureAppTestingModule());

  it('should create the app', () => {
    const fixture = TestBed.createComponent(AppComponent);
    expect(fixture.componentInstance).toBeTruthy();
  });
});
