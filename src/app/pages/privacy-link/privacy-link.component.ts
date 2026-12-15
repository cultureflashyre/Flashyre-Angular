import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { PrivacyService } from '../../services/privacy.service';
import { apiErrorCode } from '../../shared/api-error-message';

export type PrivacyLinkMode = 'verify' | 'accept' | 'decline';

const COPY: Record<PrivacyLinkMode, { title: string; text: string; button: string; done: string }> = {
  verify: {
    title: 'Confirm your request',
    text: 'Press the button to confirm that this privacy request is from you.',
    button: 'Confirm my request',
    done: 'Thank you. Your request is confirmed.'
  },
  accept: {
    title: 'Privacy notice',
    text: 'Press the button to accept the privacy notice we e-mailed to you.',
    button: 'I agree',
    done: 'Thank you. Your answer is recorded.'
  },
  decline: {
    title: 'Decline the privacy notice',
    text: 'If you decline, your data will be deleted.',
    button: 'Decline and delete my data',
    done: 'Thank you. Your answer is recorded and your data will be deleted.'
  }
};

/**
 * One page for the three links in privacy e-mails. Nothing is sent until the person presses the button,
 * because mail scanners open links by themselves.
 */
@Component({
  standalone: true,
  selector: 'app-privacy-link',
  templateUrl: './privacy-link.component.html',
  styleUrls: ['./privacy-link.component.css'],
  imports: [CommonModule, RouterLink]
})
export class PrivacyLinkComponent implements OnInit {
  mode: PrivacyLinkMode = 'verify';
  state: 'ready' | 'working' | 'done' | 'invalid' | 'failed' = 'ready';
  private token = '';

  constructor(private route: ActivatedRoute, private privacy: PrivacyService) {}

  get copy() {
    return COPY[this.mode];
  }

  ngOnInit(): void {
    this.mode = this.route.snapshot.data['mode'];
    this.token = this.route.snapshot.queryParamMap.get('token') || '';
    if (!this.token) this.state = 'invalid';
  }

  confirm(): void {
    if (this.state === 'working') return;
    this.state = 'working';
    const send = {
      verify: () => this.privacy.verify(this.token),
      accept: () => this.privacy.acceptNotice(this.token),
      decline: () => this.privacy.declineNotice(this.token)
    }[this.mode];
    send().subscribe({
      next: () => this.state = 'done',
      // VALIDATION_ERROR here can only be the token (it is the one value sent), e.g. a cut or doubled link
      error: err => this.state = ['TOKEN_INVALID', 'VALIDATION_ERROR'].includes(apiErrorCode(err) ?? '')
        ? 'invalid' : 'failed'
    });
  }
}
