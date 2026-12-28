import { Injectable, OnDestroy, Injector } from '@angular/core';
import { Router } from '@angular/router';
import { BehaviorSubject, Subject, Observable, Subscription, timer } from 'rxjs';
import { tap } from 'rxjs/operators';
import { environment } from 'src/environments/environment';
import { ReportAlert, RecruiterWorkflowBulkImportService } from './recruiter-workflow-bulk-import.service';
import { CandidateExport, ExportScope, SuperAdminService } from './super-admin.service';
import { tokenStore } from '../utils/token-store';
import { exportFileName, saveDownload } from '../utils/save-download';

export interface ToastMessage {
  id: string;
  title: string;
  message: string;
  type: 'info' | 'success' | 'warning' | 'error';
  timestamp: Date;
  actionLabel?: string;
  actionCallback?: () => void;
  autoDismiss?: boolean;
}

export interface ApprovalNotificationEvent {
  request_id: string;
  type: 'NEW_REQUEST' | 'STATUS_CHANGE';
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'EXPIRED';
  requester_name?: string;
  requester_id?: string;
  candidate_count?: number;
  reviewed_by_name?: string;
  report_params?: any;
  created_at?: string;
  updated_at?: string;
}

@Injectable({
  providedIn: 'root'
})
export class ApprovalNotificationService implements OnDestroy {
  private readonly STORAGE_KEY_PENDING = 'flashyre_last_acknowledged_pending_request_id';
  private readonly STORAGE_KEY_APPROVED = 'flashyre_last_acknowledged_approved_request_id';

  private latestPendingRequestId: string | null = null;
  private latestApprovedRequestId: string | null = null;
  private lastToastedPendingRequestId: string | null = null;
  private lastToastedApprovedRequestId: string | null = null;

  // Circuit breaker & 429 rate limit backoff
  private throttledUntil: number = 0;

  // Request deduplication & cooldown tracking
  private lastPendingFetchTime: number = 0;
  private lastApprovedFetchTime: number = 0;
  private readonly FETCH_COOLDOWN_MS: number = 5000;
  private readonly FALLBACK_POLL_INTERVAL_MS: number = 60000;

  // Lifecycle & listener registration state
  private isInitialized: boolean = false;

  // Time window constant (5 days) and storage key prefix
  public readonly MAX_NOTIFICATION_DAYS = 5;
  private readonly STORAGE_KEY_LAST_SEEN_PREFIX = 'flashyre_notif_last_seen_';

  // Unread badge count observable (cleared on exit)
  private unreadCount$ = new BehaviorSubject<number>(0);
  public unreadCount: Observable<number> = this.unreadCount$.asObservable();

  // Total recent count in last 5 days (for See More calculation)
  private totalRecentCount$ = new BehaviorSubject<number>(0);
  public totalRecentCount: Observable<number> = this.totalRecentCount$.asObservable();

  // Real-time pending count observable for Super Admin badges
  private pendingCount$ = new BehaviorSubject<number>(0);
  public pendingCount: Observable<number> = this.pendingCount$.asObservable();

  // Real-time approved reports count observable for Recruiter badges
  private approvedReportsCount$ = new BehaviorSubject<number>(0);
  public approvedReportsCount: Observable<number> = this.approvedReportsCount$.asObservable();

  // Active approval request items for dropdown preview (capped at 5 recent)
  private pendingRequests$ = new BehaviorSubject<any[]>([]);
  public pendingRequests: Observable<any[]> = this.pendingRequests$.asObservable();

  private myApprovedRequests$ = new BehaviorSubject<any[]>([]);
  public myApprovedRequests: Observable<any[]> = this.myApprovedRequests$.asObservable();

  // Real-time unacknowledged alert observable for banners and persistent UI
  private hasUnacknowledgedAlert$ = new BehaviorSubject<boolean>(false);
  public hasUnacknowledgedAlert: Observable<boolean> = this.hasUnacknowledgedAlert$.asObservable();

  // Emitted when user clicks notification bell or closes banner to dismiss active alerts
  private alertsDismissed$ = new Subject<void>();
  public alertsDismissed: Observable<void> = this.alertsDismissed$.asObservable();

  // Observable stream of notification events
  private notificationEvents$ = new Subject<ApprovalNotificationEvent>();
  public notificationEvents: Observable<ApprovalNotificationEvent> = this.notificationEvents$.asObservable();

  // Observable stream of Toast alerts
  private toastMessages$ = new Subject<ToastMessage>();
  public toastMessages: Observable<ToastMessage> = this.toastMessages$.asObservable();

  private currentListeningRecruiterId: string | null = null;

  // The super admin's own background candidate exports
  // Recruiters whose small downloads added up past the limit (super admins)
  private alerts$ = new BehaviorSubject<ReportAlert[]>([]);
  public reportAlerts: Observable<ReportAlert[]> = this.alerts$.asObservable();
  private alertUnread = 0;
  private toastedAlertIds = new Set<string>();
  private myExports$ = new BehaviorSubject<CandidateExport[]>([]);
  public myExports: Observable<CandidateExport[]> = this.myExports$.asObservable();
  private exportPreparing$ = new BehaviorSubject<boolean>(false);
  public exportPreparing: Observable<boolean> = this.exportPreparing$.asObservable();
  private preparingExportIds = new Set<string>();
  private exportTimer: Subscription | null = null;
  private readonly EXPORT_POLL_MS = 5000;
  private requestUnread = 0;
  private exportUnread = 0;
  private knownRejectedIds: Set<string> | null = null;

  // Background polling heartbeat & Idle awareness
  private heartbeatSub: Subscription | null = null;
  private visibilityListener: (() => void) | null = null;
  private originalDocumentTitle: string = '';
  private titleFlashInterval: any = null;

  constructor(
    private router: Router,
    private injector: Injector
  ) {
    this.setupTitleFlashListeners();
  }

  private setupTitleFlashListeners(): void {
    if (typeof document !== 'undefined') {
      this.originalDocumentTitle = document.title || 'Flashyre';
    }

    this.hasUnacknowledgedAlert$.subscribe(hasAlert => {
      if (hasAlert) {
        this.startTitleFlash();
      } else {
        this.stopTitleFlash();
      }
    });

    this.alertsDismissed$.subscribe(() => {
      this.stopTitleFlash();
    });
  }

  /**
   * Request browser native notification permission.
   */
  public requestNotificationPermission(): void {
    if (typeof window !== 'undefined' && 'Notification' in window) {
      if (Notification.permission === 'default') {
        Notification.requestPermission().then(permission => {
          console.log('Browser notification permission status:', permission);
        }).catch(e => {
          console.warn('Could not request notification permission:', e);
        });
      }
    }
  }

  /**
   * Displays native browser notification if granted.
   */
  private showNativeNotification(title: string, body: string): void {
    if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
      try {
        new Notification(title, {
          body,
          icon: (environment as any).fh_logo_thumbnail || '/favicon.ico',
        });
      } catch (err) {
        console.warn('Could not display native notification:', err);
      }
    }
  }

  /**
   * Dispatches a global toast notification.
   * If autoDismiss is false, the toast remains visible until acknowledged or dismissed.
   */
  public showToast(
    title: string,
    message: string,
    type: 'info' | 'success' | 'warning' | 'error' = 'info',
    actionLabel?: string,
    actionCallback?: () => void,
    autoDismiss: boolean = true
  ): void {
    const toast: ToastMessage = {
      id: Math.random().toString(36).substring(2, 9),
      title,
      message,
      type,
      timestamp: new Date(),
      actionLabel,
      actionCallback,
      autoDismiss
    };
    this.toastMessages$.next(toast);
  }

  /**
   * Evaluates if a notification timestamp is within the last 5 days.
   */
  public isWithinLast5Days(dateString?: string): boolean {
    if (!dateString) return true;
    try {
      const itemTime = new Date(dateString).getTime();
      if (isNaN(itemTime)) return true;
      const fiveDaysAgo = Date.now() - (this.MAX_NOTIFICATION_DAYS * 24 * 60 * 60 * 1000);
      return itemTime >= fiveDaysAgo;
    } catch {
      return true;
    }
  }

  /**
   * Retrieves the timestamp of when the user last closed/viewed the notification dropdown.
   */
  public getLastSeenTimestamp(): Date {
    if (typeof localStorage === 'undefined') return new Date(0);
    const userId = localStorage.getItem('user_id') || localStorage.getItem('userId') || 'anon';
    const isSuper = localStorage.getItem('isSuperUser') === 'true' ||
                    (localStorage.getItem('userType') || '').toLowerCase() === 'admin';
    const key = `${this.STORAGE_KEY_LAST_SEEN_PREFIX}${isSuper ? 'admin' : userId}`;
    const stored = localStorage.getItem(key);
    return stored ? new Date(stored) : new Date(0);
  }

  /**
   * Checks if an individual notification item is unread (created after lastSeenTimestamp).
   */
  public isItemUnread(item: any): boolean {
    if (!item) return false;
    const itemTimeStr = item.created_at || item.updated_at;
    if (!itemTimeStr) return false;
    const itemTime = new Date(itemTimeStr).getTime();
    if (isNaN(itemTime)) return false;
    const lastSeenTime = this.getLastSeenTimestamp().getTime();
    return itemTime > lastSeenTime;
  }

  /**
   * Marks current active pending/approved requests as acknowledged/seen by user.
   * Updates lastSeenTimestamp in localStorage and resets unreadCount to 0,
   * causing the bell badge count to disappear (Facebook/Instagram pattern).
   */
  public markNotificationsAsSeen(): void {
    if (typeof localStorage !== 'undefined') {
      const userId = localStorage.getItem('user_id') || localStorage.getItem('userId') || 'anon';
      const isSuper = localStorage.getItem('isSuperUser') === 'true' ||
                      (localStorage.getItem('userType') || '').toLowerCase() === 'admin';
      const key = `${this.STORAGE_KEY_LAST_SEEN_PREFIX}${isSuper ? 'admin' : userId}`;
      localStorage.setItem(key, new Date().toISOString());

      if (isSuper) {
        const pendingList = this.pendingRequests$.getValue();
        const reqId = this.latestPendingRequestId ||
          (pendingList && pendingList.length > 0 ? (pendingList[0].id || pendingList[0].request_id) : null);
        if (reqId) {
          this.latestPendingRequestId = String(reqId);
          localStorage.setItem(this.STORAGE_KEY_PENDING, String(reqId));
        }
      } else {
        const approvedList = this.myApprovedRequests$.getValue();
        const reqId = this.latestApprovedRequestId ||
          (approvedList && approvedList.length > 0 ? (approvedList[0].id || approvedList[0].request_id) : null);
        if (reqId) {
          this.latestApprovedRequestId = String(reqId);
          localStorage.setItem(this.STORAGE_KEY_APPROVED, String(reqId));
        }
      }
    }

    // Immediately clear unread badge count
    this.requestUnread = 0;
    this.exportUnread = 0;
    this.alertUnread = 0;
    this.unreadCount$.next(0);
    this.hasUnacknowledgedAlert$.next(false);
    this.alertsDismissed$.next();
  }

  /**
   * Sets the pending count manually (e.g. from initial REST API fetch).
   */
  public setPendingCount(count: number): void {
    this.pendingCount$.next(count);
  }

  /**
   * Evaluates HTTP error response for status 429 (Too Many Requests) and activates backoff cooldown.
   */
  private handle429Throttling(err: any): void {
    if (err && err.status === 429) {
      let retryAfterSeconds = 60;
      if (err.headers && typeof err.headers.get === 'function') {
        const headerVal = err.headers.get('Retry-After') || err.headers.get('retry-after');
        if (headerVal) {
          const parsed = parseInt(headerVal, 10);
          if (!isNaN(parsed) && parsed > 0) {
            retryAfterSeconds = parsed;
          }
        }
      } else if (err.error && typeof err.error.detail === 'string') {
        const match = err.error.detail.match(/(\d+)\s+seconds/);
        if (match && match[1]) {
          const parsed = parseInt(match[1], 10);
          if (!isNaN(parsed) && parsed > 0) {
            retryAfterSeconds = parsed;
          }
        }
      }
      this.throttledUntil = Date.now() + (retryAfterSeconds * 1000);
      console.warn(
        `[ApprovalNotificationService] Throttling active (HTTP 429). Backing off for ${retryAfterSeconds}s until ${new Date(this.throttledUntil).toLocaleTimeString()}`
      );
    }
  }

  /**
   * Refreshes pending requests via REST API and evaluates acknowledgment state.
   * Includes circuit breaker 429 backoff and 5-second request deduplication cooldown.
   */
  public refreshPendingRequests(force: boolean = false): void {
    if (Date.now() < this.throttledUntil) {
      console.log(`[ApprovalNotificationService] Throttling active (429 cooldown), skipping fetch until ${new Date(this.throttledUntil).toLocaleTimeString()}`);
      return;
    }

    const now = Date.now();
    if (!force && (now - this.lastPendingFetchTime < this.FETCH_COOLDOWN_MS)) {
      console.log('[ApprovalNotificationService] Skipping duplicate pending requests fetch (5s cooldown active)');
      return;
    }
    this.lastPendingFetchTime = now;

    try {
      const bulkService = this.injector.get(RecruiterWorkflowBulkImportService);
      bulkService.getPendingApprovalCount().subscribe({
        next: (res) => this.pendingCount$.next(res.count || 0),
        error: (err) => {
          this.handle429Throttling(err);
          console.warn('Failed to fetch pending approval count:', err);
        }
      });
      bulkService.getReportAlerts().subscribe({
        next: (alerts) => this.handleAlerts(alerts || []),
        error: (err) => {
          this.handle429Throttling(err);
          console.warn('Failed to fetch download alerts:', err);
        }
      });
      bulkService.getApprovalRequests('PENDING', 1).subscribe({
        next: (res) => {
          const results = res.results || [];
          this.handlePendingRequestsUpdate(results);
        },
        error: (err) => {
          this.handle429Throttling(err);
          console.warn('Failed to fetch pending requests list:', err);
        }
      });
    } catch (e) {
      console.warn('Error refreshing pending requests:', e);
    }
  }

  private handleAlerts(list: ReportAlert[]): void {
    this.alerts$.next(list.slice(0, 5));
    const lastSeen = this.getLastSeenTimestamp().getTime();
    const unread = list.filter(a => new Date(a.created_at).getTime() > lastSeen);
    this.alertUnread = unread.length;
    this.unreadCount$.next(this.requestUnread + this.exportUnread + this.alertUnread);
    for (const alert of unread.filter(a => !this.toastedAlertIds.has(a.id))) {
      this.toastedAlertIds.add(alert.id);
      this.showToast('⚠️ Downloads over the limit',
        `${alert.name} (${alert.email}, ${alert.phone || 'no phone'}) has downloaded ${alert.candidate_count} candidates in 7 days.`,
        'warning', undefined, undefined, false);
    }
  }

  /** A large report is being built: look for it shortly, and announce it in the bell. */
  public trackExport(id: string): void {
    this.preparingExportIds.add(id);
    this.exportPreparing$.next(true);
    this.startPollingHeartbeat();
    this.watchExports();
  }

  private handlePendingRequestsUpdate(list: any[]): void {
    const rawList = list || [];
    // Filter to items within the last 5 days
    const recent5Days = rawList.filter(item => this.isWithinLast5Days(item.created_at || item.updated_at));
    this.totalRecentCount$.next(recent5Days.length);
    this.pendingRequests$.next(recent5Days.slice(0, 5));

    // Calculate unread badge count against lastSeenTimestamp
    const lastSeen = this.getLastSeenTimestamp().getTime();
    const unread = recent5Days.filter(item => {
      const t = new Date(item.created_at || item.updated_at || 0).getTime();
      return t > lastSeen;
    }).length;
    this.requestUnread = unread;
    this.unreadCount$.next(this.requestUnread + this.exportUnread + this.alertUnread);

    if (recent5Days.length === 0) {
      this.latestPendingRequestId = null;
      this.hasUnacknowledgedAlert$.next(false);
      return;
    }

    const latest = recent5Days[0];
    const latestId = String(latest.id || latest.request_id);
    if (this.latestPendingRequestId && this.latestPendingRequestId !== latestId) {
      this.notificationEvents$.next({ request_id: latestId, type: 'NEW_REQUEST', status: 'PENDING' });
    }
    this.latestPendingRequestId = latestId;
    const storedId = typeof localStorage !== 'undefined' ? localStorage.getItem(this.STORAGE_KEY_PENDING) : null;

    if (storedId === latestId) {
      this.hasUnacknowledgedAlert$.next(false);
    } else {
      this.hasUnacknowledgedAlert$.next(true);

      if (this.lastToastedPendingRequestId !== latestId) {
        this.lastToastedPendingRequestId = latestId;
        this.playGentleChime();
        const requester = latest.requested_by_name || 'A recruiter';
        const countStr = latest.candidate_count ? ` (${latest.candidate_count} candidates)` : '';
        const title = '📋 New Report Approval Request';
        const msg = `${requester} requested an export of candidates${countStr} requiring your approval.`;

        this.showToast(
          title,
          msg,
          'warning',
          'Review Request',
          () => {
            this.router.navigate(['/recruiter-workflow-bulk-import'], { queryParams: { tab: 'approvals' } });
          },
          false // autoDismiss: false
        );
      }
    }
  }

  /**
   * Refreshes approved requests for recruiter via REST API and evaluates acknowledgment state.
   * Includes circuit breaker 429 backoff and 5-second request deduplication cooldown.
   */
  public refreshMyApprovedRequests(force: boolean = false): void {
    if (Date.now() < this.throttledUntil) {
      console.log(`[ApprovalNotificationService] Throttling active (429 cooldown), skipping fetch until ${new Date(this.throttledUntil).toLocaleTimeString()}`);
      return;
    }

    const now = Date.now();
    if (!force && (now - this.lastApprovedFetchTime < this.FETCH_COOLDOWN_MS)) {
      console.log('[ApprovalNotificationService] Skipping duplicate recruiter approved requests fetch (5s cooldown active)');
      return;
    }
    this.lastApprovedFetchTime = now;

    try {
      const bulkService = this.injector.get(RecruiterWorkflowBulkImportService);
      bulkService.getMyApprovalRequests().subscribe({
        next: (requests) => {
          const approved = (requests || []).filter(r => r.status === 'APPROVED');
          this.approvedReportsCount$.next(approved.length);
          this.handleApprovedRequestsUpdate(approved);
          this.announceRejections(requests || []);
        },
        error: (err) => {
          this.handle429Throttling(err);
          console.warn('Failed to fetch my approval requests:', err);
        }
      });
    } catch (e) {
      console.warn('Error refreshing recruiter approved requests:', e);
    }
  }

  /** A rejection seen for the first time since this page was opened. */
  private announceRejections(requests: any[]): void {
    const rejected = requests.filter(r => r.status === 'REJECTED');
    const known = this.knownRejectedIds;
    this.knownRejectedIds = new Set(rejected.map(r => String(r.id)));
    if (!known) return;
    for (const request of rejected.filter(r => !known.has(String(r.id)))) {
      this.notificationEvents$.next({ request_id: String(request.id), type: 'STATUS_CHANGE', status: 'REJECTED' });
      this.showToast(
        '❌ Report Request Rejected',
        `Your candidate report request was rejected by ${request.reviewed_by_name || 'Super Admin'}.`,
        'error',
        'View Details',
        () => this.router.navigate(['/recruiter-workflow-bulk-import'], { queryParams: { tab: 'approvals' } }),
        false
      );
    }
  }

  private handleApprovedRequestsUpdate(list: any[]): void {
    const rawList = list || [];
    // Filter to items within the last 5 days
    const recent5Days = rawList.filter(item => this.isWithinLast5Days(item.updated_at || item.created_at));
    this.totalRecentCount$.next(recent5Days.length);
    this.myApprovedRequests$.next(recent5Days.slice(0, 5));

    // Calculate unread badge count against lastSeenTimestamp
    const lastSeen = this.getLastSeenTimestamp().getTime();
    const unread = recent5Days.filter(item => {
      const t = new Date(item.updated_at || item.created_at || 0).getTime();
      return t > lastSeen;
    }).length;
    this.requestUnread = unread;
    this.unreadCount$.next(this.requestUnread + this.exportUnread + this.alertUnread);

    if (recent5Days.length === 0) {
      this.latestApprovedRequestId = null;
      this.hasUnacknowledgedAlert$.next(false);
      return;
    }

    const latest = recent5Days[0];
    const latestId = String(latest.id || latest.request_id);
    if (this.latestApprovedRequestId && this.latestApprovedRequestId !== latestId) {
      this.notificationEvents$.next({ request_id: latestId, type: 'STATUS_CHANGE', status: 'APPROVED' });
    }
    this.latestApprovedRequestId = latestId;
    const storedId = typeof localStorage !== 'undefined' ? localStorage.getItem(this.STORAGE_KEY_APPROVED) : null;

    if (storedId === latestId) {
      this.hasUnacknowledgedAlert$.next(false);
    } else {
      this.hasUnacknowledgedAlert$.next(true);

      if (this.lastToastedApprovedRequestId !== latestId) {
        this.lastToastedApprovedRequestId = latestId;
        this.playGentleChime();
        const approver = latest.reviewed_by_name || 'Super Admin';
        const title = '✅ Report Request Approved';
        const msg = `Your candidate report request has been approved by ${approver}. Click "Download Report" to save it.`;
        const format = (latest.report_params?.format || 'xlsx').toLowerCase();

        this.showToast(
          title,
          msg,
          'success',
          'Download Report',
          () => this.downloadReportDirectly(latest.id || latest.request_id, format),
          false // autoDismiss: false
        );
      }
    }
  }

  /**
   * Returns true if the notification polling is already running for the signed-in user.
   */
  public isListeningActive(): boolean {
    return this.isInitialized && this.heartbeatSub !== null && !this.heartbeatSub.closed;
  }

  /**
   * Starts the notification polling for the current user. Safe to call repeatedly.
   */
  public initGlobalListeners(): void {
    const token = typeof localStorage !== 'undefined' ? tokenStore.getAccess() : null;
    if (!token) {
      this.stopListening();
      return;
    }

    if (this.isListeningActive()) {
      return;
    }

    const isSuper = localStorage.getItem('isSuperUser') === 'true' ||
                    (localStorage.getItem('userType') || '').toLowerCase() === 'admin';
    const userId = localStorage.getItem('user_id') || localStorage.getItem('userId');

    if (isSuper) {
      this.startListeningForSuperAdmin();
    } else if (userId) {
      this.startListeningForRecruiter(String(userId));
    }
  }

  public startListeningForSuperAdmin(): void {
    this.requestNotificationPermission();
    this.startPollingHeartbeat();
    this.refreshPendingRequests();
    this.refreshExports();
  }

  public startListeningForRecruiter(userId: string): void {
    if (!userId) return;
    this.currentListeningRecruiterId = String(userId);
    this.requestNotificationPermission();
    this.startPollingHeartbeat();
    this.refreshMyApprovedRequests();
  }

  /**
   * Asks the server every 60 seconds, and when the tab is shown again.
   */
  public startPollingHeartbeat(): void {
    this.isInitialized = true;
    if (this.heartbeatSub) {
      return;
    }

    const poll = () => {
      if (!tokenStore.getAccess()) {
        this.stopListening();
        return;
      }
      const isSuper = localStorage.getItem('isSuperUser') === 'true' ||
                      (localStorage.getItem('userType') || '').toLowerCase() === 'admin';
      if (isSuper) {
        this.refreshPendingRequests();
        this.refreshExports();
      } else if (localStorage.getItem('user_id') || localStorage.getItem('userId')) {
        this.refreshMyApprovedRequests();
      }
    };

    this.heartbeatSub = timer(this.FALLBACK_POLL_INTERVAL_MS, this.FALLBACK_POLL_INTERVAL_MS).subscribe(poll);

    if (typeof document !== 'undefined' && !this.visibilityListener) {
      this.visibilityListener = () => {
        if (document.visibilityState === 'visible') poll();
      };
      document.addEventListener('visibilitychange', this.visibilityListener);
    }
  }

  /** Starts the background export; the bell reports it when the file is ready. */
  public startCandidateExport(scope: ExportScope): Observable<CandidateExport> {
    return this.injector.get(SuperAdminService).startCandidateExport(scope).pipe(
      tap(started => this.trackExport(started.id))
    );
  }

  public refreshExports(): void {
    this.injector.get(SuperAdminService).getCandidateExports().subscribe({
      next: list => this.handleExports(list || []),
      error: (err) => {
        this.handle429Throttling(err);
        console.warn('Failed to fetch candidate exports:', err);
        if (this.preparingExportIds.size) this.watchExports();
      }
    });
  }

  /** Looks again shortly while a file is being built. */
  private watchExports(): void {
    if (this.exportTimer) return;
    this.exportTimer = timer(this.EXPORT_POLL_MS).subscribe(() => {
      this.exportTimer = null;
      this.refreshExports();
    });
  }

  private handleExports(list: CandidateExport[]): void {
    for (const item of list) {
      if (item.status === 'PREPARING') {
        this.preparingExportIds.add(item.id);
      } else if (this.preparingExportIds.delete(item.id)) {
        if (item.status === 'READY') {
          this.playGentleChime();
          const what = item.scope === 'needs_info' ? 'Needs info export' : item.scope === 'report' ? 'Report' : 'Candidate export';
          this.showToast(`✅ ${what} ready`, `${item.candidate_count} candidates are ready to download.`,
            'success', 'Download', () => this.downloadExport(item.id), false);
        } else if (item.status === 'FAILED') {
          this.showToast('❌ Download could not be prepared', 'The file could not be built. Please try again.', 'error');
        }
      }
    }
    const ready = list.filter(e => e.status === 'READY' && this.isWithinLast5Days(e.ready_at || e.created_at));
    this.myExports$.next(ready.slice(0, 5));
    const lastSeen = this.getLastSeenTimestamp().getTime();
    this.exportUnread = ready.filter(e => new Date(e.ready_at || e.created_at).getTime() > lastSeen).length;
    this.unreadCount$.next(this.requestUnread + this.exportUnread + this.alertUnread);

    const preparing = list.some(e => e.status === 'PREPARING');
    this.exportPreparing$.next(preparing);
    if (preparing) this.watchExports();
  }

  public downloadExport(id: string): void {
    this.injector.get(SuperAdminService).downloadCandidateExport(id).subscribe({
      next: (blob: Blob) => saveDownload(blob, exportFileName(blob)),
      error: (err) => {
        console.error('Export download failed:', err);
        this.showToast('❌ Download Failed', 'Could not download the export. It may have expired.', 'error');
      }
    });
  }

  /**
   * Flashes browser document title between action notice and original title.
   */
  public startTitleFlash(): void {
    if (typeof document === 'undefined') return;
    if (!this.originalDocumentTitle) {
      this.originalDocumentTitle = document.title || 'Flashyre';
    }

    if (this.titleFlashInterval) {
      return;
    }

    let showNotice = true;
    this.titleFlashInterval = setInterval(() => {
      if (typeof document === 'undefined') return;
      const count = this.pendingCount$.getValue() || this.approvedReportsCount$.getValue() || 1;
      if (showNotice) {
        document.title = `(${count}) 📋 Action Required! - Flashyre`;
      } else {
        document.title = this.originalDocumentTitle || 'Flashyre';
      }
      showNotice = !showNotice;
    }, 1500);
  }

  /**
   * Restores original browser document title.
   */
  public stopTitleFlash(): void {
    if (this.titleFlashInterval) {
      clearInterval(this.titleFlashInterval);
      this.titleFlashInterval = null;
    }
    if (typeof document !== 'undefined' && this.originalDocumentTitle) {
      document.title = this.originalDocumentTitle;
    }
  }

  /**
   * Plays a subtle, gentle double-chime using Web Audio API to alert idle users.
   */
  public playGentleChime(): void {
    if (typeof window === 'undefined') return;
    try {
      const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioContextClass) return;
      const ctx = new AudioContextClass();
      if (ctx.state === 'suspended') {
        ctx.resume();
      }
      const now = ctx.currentTime;

      // Note 1: D5 (587.33 Hz)
      const osc1 = ctx.createOscillator();
      const gain1 = ctx.createGain();
      osc1.type = 'sine';
      osc1.frequency.setValueAtTime(587.33, now);
      gain1.gain.setValueAtTime(0.08, now);
      gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
      osc1.connect(gain1);
      gain1.connect(ctx.destination);
      osc1.start(now);
      osc1.stop(now + 0.3);

      // Note 2: A5 (880.00 Hz)
      const osc2 = ctx.createOscillator();
      const gain2 = ctx.createGain();
      osc2.type = 'sine';
      osc2.frequency.setValueAtTime(880.00, now + 0.1);
      gain2.gain.setValueAtTime(0.08, now + 0.1);
      gain2.gain.exponentialRampToValueAtTime(0.001, now + 0.4);
      osc2.connect(gain2);
      gain2.connect(ctx.destination);
      osc2.start(now + 0.1);
      osc2.stop(now + 0.4);
    } catch {
      // Ignored if browser restricts autoplay audio
    }
  }

  /**
   * Directly downloads approved report in the background from any page.
   */
  public downloadReportDirectly(requestId: string, format: string = 'xlsx'): void {
    try {
      const bulkService = this.injector.get(RecruiterWorkflowBulkImportService);
      this.showToast('📥 Downloading Report', 'Fetching your approved report file...', 'info');

      bulkService.downloadApprovedReport(requestId).subscribe({
        next: (blob: Blob) => {
          const ext = format === 'csv' ? 'csv' : 'xlsx';
          const filename = `Candidate_Report_${requestId.substring(0, 8)}.${ext}`;
          saveDownload(blob, filename);
          this.showToast('✅ Download Complete', `Report "${filename}" downloaded successfully.`, 'success');
        },
        error: (err) => {
          console.error('Direct download failed:', err);
          this.showToast('❌ Download Failed', 'Could not download report file. Click to view requests tab.', 'error', 'View Tab', () => {
            this.router.navigate(['/recruiter-workflow-bulk-import'], { queryParams: { tab: 'approvals' } });
          });
        }
      });
    } catch (e) {
      console.warn('Could not trigger direct download:', e);
      this.router.navigate(['/recruiter-workflow-bulk-import'], { queryParams: { tab: 'approvals' } });
    }
  }

  public stopListening(): void {
    this.currentListeningRecruiterId = null;
    if (this.heartbeatSub) {
      this.heartbeatSub.unsubscribe();
      this.heartbeatSub = null;
    }
    this.exportTimer?.unsubscribe();
    this.exportTimer = null;
    this.preparingExportIds.clear();
    this.exportPreparing$.next(false);
    this.myExports$.next([]);
    this.alerts$.next([]);
    this.alertUnread = 0;
    this.toastedAlertIds.clear();
    this.requestUnread = 0;
    this.exportUnread = 0;
    this.knownRejectedIds = null;
    this.latestPendingRequestId = null;
    this.latestApprovedRequestId = null;
    if (typeof document !== 'undefined' && this.visibilityListener) {
      document.removeEventListener('visibilitychange', this.visibilityListener);
      this.visibilityListener = null;
    }
    this.stopTitleFlash();
    this.isInitialized = false;
  }

  ngOnDestroy(): void {
    this.stopListening();
  }
}
