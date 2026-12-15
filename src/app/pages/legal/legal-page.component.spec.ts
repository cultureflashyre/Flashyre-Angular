import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, provideRouter } from '@angular/router';
import { LegalPageComponent } from './legal-page.component';
import { LEGAL_ROUTES } from './legal.routes';

describe('LegalPageComponent', () => {
  function open(doc: 'privacy' | 'terms'): HTMLElement {
    TestBed.configureTestingModule({
      imports: [LegalPageComponent],
      providers: [provideRouter([]), { provide: ActivatedRoute, useValue: { snapshot: { data: { doc } } } }]
    });
    const fixture = TestBed.createComponent(LegalPageComponent);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('shows the Privacy Policy with its date and no unfilled markers', () => {
    const page = open('privacy');
    expect(page.querySelector('h1')?.textContent).toContain('Privacy Policy');
    expect(page.textContent).toContain('Last updated: 9 December 2026');
    expect(page.textContent).not.toContain('{{');
    expect(page.querySelectorAll('table').length).toBeGreaterThan(0);
  });

  it('shows the Terms and Conditions', () => {
    const page = open('terms');
    expect(page.querySelector('h1')?.textContent).toContain('Terms');
    expect(page.textContent).not.toContain('{{');
  });

  it('is public: no sign-in guard on either address', () => {
    for (const path of ['privacy-policy', 'terms']) {
      const route = LEGAL_ROUTES.find(r => r.path === path);
      expect(route).withContext(path).toBeDefined();
      expect(route?.canActivate).toBeUndefined();
    }
  });
});
