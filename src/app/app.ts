import { ChangeDetectionStrategy, Component, HostListener, inject, signal } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AppStoreService } from './core/services/app-store.service';
import { PwaUpdateService } from './core/services/pwa-update.service';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  templateUrl: './app.html',
  styleUrl: './app.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class App {
  readonly store = inject(AppStoreService);
  readonly pwaUpdate = inject(PwaUpdateService);
  readonly menuOpen = signal(false);
  readonly online = signal(navigator.onLine);
  readonly fileBusy = signal(false);
  readonly fileError = signal('');

  @HostListener('window:beforeunload', ['$event'])
  warnDuringSave(event: BeforeUnloadEvent): void {
    if (this.store.fileBusy()) event.preventDefault();
  }

  toggleMenu(): void { this.menuOpen.update(value => !value); }
  closeMenu(): void { this.menuOpen.set(false); }

  readonly recovering = new URLSearchParams(location.search).get('recover') === '1';
  readonly recoveryResult = signal('');

  openDataFile() {
    return this.runFileAction(async () => {
      await this.store.openDataFile();
      if (this.recovering) {
        try {
          this.recoveryResult.set(await this.store.recoverEarlierQuotes());
        } catch (error) {
          this.recoveryResult.set('Recovery failed. ' + (error instanceof Error ? error.message : 'Check the original browser.'));
        }
      }
    });
  }
  createDataFile() { return this.runFileAction(() => this.store.createNewDataFile()); }

  @HostListener('window:online') setOnline(): void { this.online.set(true); }
  @HostListener('window:offline') setOffline(): void { this.online.set(false); }

  private async runFileAction(action: () => Promise<void>): Promise<void> {
    this.fileError.set('');
    try {
      const pending = action();
      this.fileBusy.set(true);
      await pending;
    } catch (error: unknown) {
      if (!this.store.isFilePickerCancellation(error)) {
        this.fileError.set(error instanceof Error ? error.message : 'Unable to access the selected data file.');
      }
    } finally {
      this.fileBusy.set(false);
    }
  }
}
