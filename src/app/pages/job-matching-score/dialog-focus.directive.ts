import { AfterViewInit, Directive, ElementRef, HostListener, OnDestroy, inject } from '@angular/core';

const FOCUSABLE = 'a[href], button:not([disabled]), input, select, textarea, [tabindex="0"]';

// For a pop-up window: takes the focus when it opens, keeps Tab inside it, and gives the focus
// back to whatever opened it.
@Directive({
  standalone: true,
  selector: '[appDialogFocus]',
  host: { tabindex: '-1' }
})
export class DialogFocusDirective implements AfterViewInit, OnDestroy {
  private readonly dialog = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly opener = document.activeElement as HTMLElement | null;

  ngAfterViewInit() {
    this.dialog.focus();
  }

  ngOnDestroy() {
    this.opener?.focus();
  }

  @HostListener('keydown', ['$event'])
  keepTabInside(event: KeyboardEvent) {
    if (event.key !== 'Tab') return;
    const inside = Array.from(this.dialog.querySelectorAll<HTMLElement>(FOCUSABLE));
    const first = inside[0];
    const last = inside[inside.length - 1];
    const at = document.activeElement;
    const leaving = event.shiftKey ? at === first || at === this.dialog : at === last;
    if (!first || !leaving) return;
    event.preventDefault();
    (event.shiftKey ? last : first).focus();
  }
}
