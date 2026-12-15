import { Routes } from '@angular/router';

/** Public: no sign-in guard, anyone with the link can read them. */
export const LEGAL_ROUTES: Routes = [
  {
    path: 'privacy-policy',
    loadComponent: () => import('./legal-page.component').then(m => m.LegalPageComponent),
    data: { doc: 'privacy' }
  },
  {
    path: 'terms',
    loadComponent: () => import('./legal-page.component').then(m => m.LegalPageComponent),
    data: { doc: 'terms' }
  }
];
