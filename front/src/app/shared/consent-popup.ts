import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { API_ORIGIN } from '../core/api-origin';
import { ConfirmService } from './confirm-dialog.component';

type Outcome = { done: boolean; ok?: boolean; title?: string; text?: string };

/**
 * Consent screens of Google and the banks (they refuse to load inside the app) open in a small popup window. Their
 * callback closes it and keeps the outcome under the one-time state (back/src/consent-result.ts); here it is asked
 * for and shown in the app's own dialog. Popup blocked: the whole tab goes to the consent screen, as before.
 */
@Injectable({ providedIn: 'root' })
export class ConsentPopup {
  private readonly http = inject(HttpClient);
  private readonly confirm = inject(ConfirmService);

  /** Opens the popup at once (inside the click, or the browser blocks it), then asks for the link. Null: not finished. */
  async open(start: () => Promise<{ url: string; state: string }>): Promise<{ ok: boolean } | null> {
    const w = 520;
    const h = 720;
    const left = Math.max(0, window.screenX + (window.outerWidth - w) / 2);
    const top = Math.max(0, window.screenY + (window.outerHeight - h) / 2);
    const popup = window.open('', 'finanzas-consent', `popup,width=${w},height=${h},left=${left},top=${top}`);
    let link: { url: string; state: string };
    try {
      link = await start();
    } catch (error) {
      popup?.close();
      throw error;
    }
    if (!popup) {
      location.href = link.url;
      return null;
    }
    popup.location.href = link.url;
    popup.focus();
    const outcome = await this.wait(link.state);
    if (!outcome) return null;
    await this.confirm.tell(outcome.text ?? '', { title: outcome.title ?? (outcome.ok ? 'Conectado' : 'No conectado') });
    return { ok: !!outcome.ok };
  }

  /** Asks every 2 s (at once when the popup pings) for up to 15 minutes: the user may take a while in the bank. */
  private wait(state: string): Promise<Outcome | null> {
    return new Promise((resolve) => {
      const until = Date.now() + 15 * 60_000;
      let timer: ReturnType<typeof setTimeout> | undefined;
      let finished = false;
      const ask = async () => {
        clearTimeout(timer);
        if (finished) return;
        try {
          const r = await firstValueFrom(this.http.get<Outcome>(`${API_ORIGIN}/api/v2/consent/${encodeURIComponent(state)}`));
          if (r.done) return end(r);
        } catch {
          // the back restarting or a network blip: keep asking
        }
        if (Date.now() > until) return end(null);
        timer = setTimeout(ask, 2000);
      };
      const ping = (e: MessageEvent) => {
        if (e.data?.finanzasConsent) void ask();
      };
      const end = (r: Outcome | null) => {
        finished = true;
        clearTimeout(timer);
        window.removeEventListener('message', ping);
        resolve(r);
      };
      window.addEventListener('message', ping);
      timer = setTimeout(ask, 2000);
    });
  }
}
