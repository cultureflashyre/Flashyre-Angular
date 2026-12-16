import { TestBed } from '@angular/core/testing';
import { Location } from '@angular/common';
import { provideRouter } from '@angular/router';
import { AppComponent } from './app.component';
import { ApprovalNotificationService } from './services/approval-notification.service';
import { tokenStore } from './utils/token-store';

/** A privacy link must not start the signed-in listeners: an old session would push the visitor to login. */
describe('AppComponent on a privacy link', () => {
  const listeners = jasmine.createSpyObj('ApprovalNotificationService',
    ['initGlobalListeners', 'stopListening', 'isListeningActive']);

  beforeEach(() => tokenStore.setAccess('old'));
  afterEach(() => tokenStore.setAccess(null));

  it('does not start the listeners', () => {
    TestBed.configureTestingModule({
      imports: [AppComponent],
      providers: [provideRouter([]), { provide: ApprovalNotificationService, useValue: listeners }]
    });
    TestBed.overrideComponent(AppComponent, { set: { imports: [], template: '', styleUrls: [] } });
    TestBed.inject(Location).go('/privacy/notice/accept?token=t');
    TestBed.createComponent(AppComponent).detectChanges();
    expect(listeners.initGlobalListeners).not.toHaveBeenCalled();
  });
});
