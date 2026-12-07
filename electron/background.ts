export interface CloseEvent {
  preventDefault(): void;
}
export interface BackgroundDependencies {
  window: {
    isDestroyed(): boolean;
    isVisible(): boolean;
    isMinimized(): boolean;
    hide(): void;
    show(): void;
    restore(): void;
    focus(): void;
  };
  enabled: () => boolean;
  trayAvailable: () => boolean;
  notify: () => void;
  quit: () => void;
}
export class BackgroundController {
  private exiting = false;
  constructor(private dependencies: BackgroundDependencies) {}
  beginQuit() {
    this.exiting = true;
  }
  show() {
    const { window } = this.dependencies;
    if (window.isDestroyed()) return;
    if (window.isMinimized()) window.restore();
    window.show();
    window.focus();
  }
  close(event: CloseEvent) {
    if (this.exiting) return;
    event.preventDefault();
    if (this.dependencies.enabled() && this.dependencies.trayAvailable()) {
      const wasVisible = this.dependencies.window.isVisible();
      this.dependencies.window.hide();
      if (wasVisible) this.dependencies.notify();
    } else this.quit();
  }
  quit() {
    if (this.exiting) return;
    this.exiting = true;
    this.dependencies.quit();
  }
}
