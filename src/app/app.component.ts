
import { Component, OnInit, OnDestroy } from '@angular/core';
import { Location } from '@angular/common';
import { RouterModule, Router, NavigationEnd } from '@angular/router';
import { NgxSpinnerModule } from 'ngx-spinner';
import { ToastNotificationComponent } from './components/toast-notification/toast-notification.component';
import { GlobalNotificationBarComponent } from './components/global-notification-bar/global-notification-bar.component';
import { ApprovalNotificationService } from './services/approval-notification.service';
import { Subscription, filter } from 'rxjs';
import { tokenStore } from './utils/token-store';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [
    RouterModule,                   // This makes <router-outlet> available in your template
    NgxSpinnerModule,               // This makes <ngx-spinner> available in your template
    ToastNotificationComponent,      // Real-time approval alerts globally across all pages
    GlobalNotificationBarComponent  // Global top banner for pending approvals and downloads
  ],
  templateUrl: './app.component.html',
  styleUrls: ['./app.component.css']
})
export class AppComponent implements OnInit, OnDestroy {
  title = 'Flashyre';
  private routerSub: Subscription | null = null;

  constructor(
    private notificationService: ApprovalNotificationService,
    private router: Router,
    private location: Location
  ) {}

  ngOnInit(): void {
    // Check if token exists before initializing global listeners on startup
    const token = typeof localStorage !== 'undefined' ? tokenStore.getAccess() : null;
    // the router has not navigated yet here, so read the address itself
    const currentUrl = this.location.path();
    const isPublicRoute = this.isPublicUrl(currentUrl);

    if (token && !isPublicRoute) {
      if (!this.notificationService.isListeningActive()) {
        this.notificationService.initGlobalListeners();
      }
    } else {
      this.notificationService.stopListening();
    }

    // Re-verify on route changes in case user authenticated or logged out
    this.routerSub = this.router.events
      .pipe(filter((event): event is NavigationEnd => event instanceof NavigationEnd))
      .subscribe((event: NavigationEnd) => {
        const hasToken = typeof localStorage !== 'undefined' ? !!tokenStore.getAccess() : false;
        const targetUrl = event.urlAfterRedirects || event.url;
        const isAuthOrPublicPage = this.isPublicUrl(targetUrl);

        if (hasToken && !isAuthOrPublicPage) {
          if (!this.notificationService.isListeningActive()) {
            this.notificationService.initGlobalListeners();
          }
        } else {
          this.notificationService.stopListening();
        }
      });
  }

  /** Pages that must not call signed-in services. */
  private isPublicUrl(url: string): boolean {
    return ['/login', '/signup', '/privacy/', '/privacy-policy', '/terms'].some(part => url.includes(part));
  }

  ngOnDestroy(): void {
    if (this.routerSub) {
      this.routerSub.unsubscribe();
      this.routerSub = null;
    }
  }
}
