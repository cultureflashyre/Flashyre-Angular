import { Component, Input } from '@angular/core';
import { DecimalPipe } from '@angular/common';

@Component({
  selector: 'match-ring',
  standalone: true,
  template: `
    <div class="ring" [style.width.px]="size" [style.height.px]="size">
      <svg [attr.width]="size" [attr.height]="size">
        <circle class="bg" [attr.cx]="size / 2" [attr.cy]="size / 2" [attr.r]="radius" fill="none" [attr.stroke-width]="stroke"></circle>
        <circle class="fg" [attr.cx]="size / 2" [attr.cy]="size / 2" [attr.r]="radius" fill="none"
          [attr.stroke-width]="stroke" [attr.stroke-dasharray]="circumference"
          [attr.stroke-dashoffset]="circumference * (1 - clamped / 100)" [style.stroke]="color"></circle>
      </svg>
      <span class="pct" [style.color]="color">{{ clamped | number:'1.0-0' }}%</span>
    </div>
  `,
  styles: [`
    :host { display: inline-block; }
    .ring { position: relative; }
    svg { transform: rotate(-90deg); display: block; }
    .bg { stroke: rgba(40, 30, 60, 0.12); }
    .fg { stroke-linecap: round; transition: stroke-dashoffset 1s cubic-bezier(.22, 1, .36, 1); }
    .pct { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; font-size: 11.5px; font-weight: 800; }
  `],
  imports: [DecimalPipe],
})
export class MatchRingComponent {
  @Input() pct: number | null = 0;
  @Input() size = 48;
  @Input() stroke = 4;

  get radius(): number { return (this.size - this.stroke) / 2; }
  get circumference(): number { return 2 * Math.PI * this.radius; }
  get clamped(): number { return Math.min(Math.max(this.pct ?? 0, 0), 100); }
  get color(): string {
    if (this.clamped >= 70) return '#2d7a5a';
    if (this.clamped >= 40) return '#8a7a3a';
    return '#8a3a3a';
  }
}
