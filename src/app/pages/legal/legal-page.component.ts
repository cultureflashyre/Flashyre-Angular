import { Component } from '@angular/core';
import { ActivatedRoute, RouterModule } from '@angular/router';
import { LEGAL_HTML } from './legal-content';

/** The public Privacy Policy and Terms pages; the route's `doc` says which one. */
@Component({
  selector: 'app-legal-page',
  standalone: true,
  imports: [RouterModule],
  template: `
    <main class="legal">
      <nav class="legal-nav" aria-label="Legal pages">
        <a routerLink="/">Flashyre</a>
        <a routerLink="/privacy-policy">Privacy Policy</a>
        <a routerLink="/terms">Terms and Conditions</a>
      </nav>
      <article [innerHTML]="html"></article>
    </main>
  `,
  styleUrls: ['./legal-page.component.css']
})
export class LegalPageComponent {
  readonly html: string;

  constructor(route: ActivatedRoute) {
    this.html = LEGAL_HTML[route.snapshot.data['doc'] as 'privacy' | 'terms'];
  }
}
