import { HttpClient } from '@angular/common/http';
import { Component, computed, effect, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { API_ORIGIN } from '../../core/api-origin';
import { PortfolioStore } from '../../core/portfolio.store';
import { isDemo } from '../../demo/demo-mode';
import { formatDay, formatMoney, formatQty } from '../../shared/format.utils';

type Deposit = { sourceId: string; day: string; amountEur: number; source: string; status: string };
type Transfer = {
  sourceId: string; day: string; symbol: string; quantity: number; to: string | null; network: string | null;
  fromAsset: string | null; fromQuantity: number | null; toAsset: string | null; status: string;
};
type Data = { since: string; lastScanAt: string | null; balanceEur: number; deposits: Deposit[]; transfers: Transfer[] };

const BASE = `${API_ORIGIN}/api/v2/neverless`;

/**
 * Neverless (no public API): deposits and crypto sent out, read from its e-mails and the bank, to note with one click
 * (back/src/neverless.ts). Buys inside Neverless are noted by hand, paid from its balance.
 */
@Component({
  selector: 'app-neverless',
  standalone: true,
  template: `
    @if (show(); as d) {
      <section class="card">
        <div class="card-head">
          <div>
            <h2>Neverless</h2>
            <span class="faint small">Saldo en euros {{ fmt.formatMoney(d.balanceEur) }} · novedades desde el {{ fmt.formatDay(d.since) }}</span>
          </div>
          <span class="spacer"></span>
          <button type="button" class="btn sm" (click)="scan()" [disabled]="busy()">{{ busy() ? 'Leyendo…' : 'Buscar en el correo' }}</button>
        </div>
        @if (newDeposits().length || newTransfers().length) {
          <ul class="list">
            @for (x of newDeposits(); track x.sourceId) {
              <li>
                <span class="tag in">Depósito</span>
                <div class="txt"><strong class="num">{{ fmt.formatMoney(x.amountEur) }}</strong> · {{ fmt.formatDay(x.day) }}<div class="faint small">{{ x.source }}</div></div>
                <button type="button" class="btn sm primary" (click)="deposit(x)" [disabled]="busy()">Apuntar</button>
                <button type="button" class="btn sm link" (click)="ignore(x.sourceId, 'deposit', x.day)">Ignorar</button>
              </li>
            }
            @for (x of newTransfers(); track x.sourceId) {
              <li>
                <span class="tag out">Envío</span>
                <div class="txt">
                  <strong class="num">{{ fmt.formatQty(x.quantity) }} {{ x.symbol }}</strong> a {{ x.to ?? 'otra cartera' }}{{ x.network ? ' (' + x.network + ')' : '' }} · {{ fmt.formatDay(x.day) }}
                  <div class="faint small">
                    @if (!x.fromAsset) { No tienes {{ x.symbol }} de Neverless en la app: apúntalo primero. }
                    @else if (x.toAsset) { De {{ x.fromAsset }} (Neverless) a {{ x.toAsset }} de tus wallets: no cuenta dos veces. }
                    @else { Sale de Neverless (no hay {{ x.symbol }} en tus wallets). }
                  </div>
                </div>
                @if (x.fromAsset) { <button type="button" class="btn sm primary" (click)="transfer(x)" [disabled]="busy()">Apuntar</button> }
                <button type="button" class="btn sm link" (click)="ignore(x.sourceId, 'transfer', x.day)">Ignorar</button>
              </li>
            }
          </ul>
        } @else {
          <p class="faint small">Nada nuevo. Las compras dentro de Neverless se apuntan a mano («Pagado con el saldo de Neverless»).</p>
        }
      </section>
    }
  `,
  styles: `
    .card-head { align-items: flex-start; }
    .spacer { flex: 1; }
    .list { list-style: none; margin: 0; padding: 0; }
    .list li { display: flex; align-items: center; gap: 10px; padding: 10px 0; border-top: 1px solid var(--border); }
    .list li:first-child { border-top: 0; }
    .txt { flex: 1; min-width: 0; }
    .tag { flex: none; font-size: 11px; font-weight: 600; padding: 3px 8px; border-radius: 999px; }
    .tag.in { background: var(--accent-soft); color: var(--accent-text); }
    .tag.out { background: var(--warn-soft); color: var(--warn-text); }
  `,
})
export class NeverlessComponent {
  private readonly http = inject(HttpClient);
  private readonly store = inject(PortfolioStore);
  protected readonly fmt = { formatDay, formatMoney, formatQty };
  protected readonly data = signal<Data | null>(null);
  protected readonly busy = signal(false);
  private scanned = false;

  protected readonly newDeposits = computed(() => (this.data()?.deposits ?? []).filter((d) => d.status === 'new'));
  protected readonly newTransfers = computed(() => (this.data()?.transfers ?? []).filter((t) => t.status === 'new'));
  /** Only for who uses Neverless: a balance or something read. */
  protected readonly show = computed(() => {
    const d = this.data();
    return d && (d.balanceEur !== 0 || d.deposits.length || d.transfers.length || this.store.assets().some((a) => a.bankName === 'Neverless')) ? d : null;
  });

  constructor() {
    effect(() => {
      this.store.version();
      void this.load();
    });
  }

  private async load(): Promise<void> {
    if (isDemo()) return;
    try {
      const d = await firstValueFrom(this.http.get<Data>(BASE));
      this.data.set(d);
      const old = !d.lastScanAt || Date.now() - Date.parse(d.lastScanAt) > 12 * 3_600_000;
      if (old && !this.scanned) {
        this.scanned = true;
        void this.scan(true);
      }
    } catch {
      this.data.set(null);
    }
  }

  protected async scan(quiet = false): Promise<void> {
    this.busy.set(true);
    try {
      const r = await firstValueFrom(this.http.post<{ added: number }>(`${BASE}/scan`, {}));
      if (!quiet) this.store.toast('ok', r.added ? `${r.added} correos nuevos de Neverless` : 'Nada nuevo en el correo de Neverless');
      this.data.set(await firstValueFrom(this.http.get<Data>(BASE)));
    } catch (error) {
      if (!quiet) this.store.error(error, 'No se pudo leer el correo.');
    } finally {
      this.busy.set(false);
    }
  }

  protected async deposit(x: Deposit): Promise<void> {
    await this.run(() => firstValueFrom(this.http.post(`${BASE}/deposits`, { sourceId: x.sourceId, day: x.day, amountEur: x.amountEur })), `${formatMoney(x.amountEur)} al saldo de Neverless`);
  }

  protected async transfer(x: Transfer): Promise<void> {
    await this.run(() => firstValueFrom(this.http.post(`${BASE}/transfers`, { sourceId: x.sourceId })), `Envío de ${x.symbol} apuntado`);
  }

  protected async ignore(sourceId: string, kind: string, day: string): Promise<void> {
    try {
      await firstValueFrom(this.http.post(`${BASE}/ignore`, { sourceId, kind, day }));
      this.data.set(await firstValueFrom(this.http.get<Data>(BASE)));
    } catch (error) {
      this.store.error(error, 'No se pudo ignorar.');
    }
  }

  private async run(action: () => Promise<unknown>, ok: string): Promise<void> {
    this.busy.set(true);
    try {
      await action();
      await this.store.changed(ok);
    } catch (error) {
      this.store.error(error, 'No se pudo apuntar.');
    } finally {
      this.busy.set(false);
    }
  }
}
