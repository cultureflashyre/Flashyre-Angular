import { Component, Input } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';

/** The two boxes every self sign-up needs. Spread these into the form group. */
export const consentControls = () => ({
  age_confirmed: new FormControl(false, Validators.requiredTrue),
  terms_accepted: new FormControl(false, Validators.requiredTrue)
});

@Component({
  selector: 'app-consent-boxes',
  standalone: true,
  imports: [ReactiveFormsModule, RouterLink],
  template: `
    <div class="consent" [formGroup]="group">
      <label><input type="checkbox" formControlName="age_confirmed" /> <span>I am 18 years of age or older.</span></label>
      <label>
        <input type="checkbox" formControlName="terms_accepted" />
        <span>I accept the <a routerLink="/terms" target="_blank">Terms and Conditions</a>
          and the <a routerLink="/privacy-policy" target="_blank">Privacy Policy</a>.</span>
      </label>
    </div>
  `,
  styles: [`
    .consent { display: flex; flex-direction: column; gap: 8px; margin: 4px 0 14px; width: 100%; text-align: left; }
    label { display: flex; align-items: flex-start; gap: 8px; font-size: 13px; line-height: 1.4; cursor: pointer; }
    input { margin-top: 2px; flex: none; }
    a { text-decoration: underline; }
  `]
})
export class ConsentBoxesComponent {
  @Input({ required: true }) group!: FormGroup;
}
