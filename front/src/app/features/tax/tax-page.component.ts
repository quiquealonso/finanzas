import { Component, computed, effect, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { PortfolioApi } from '../../core/portfolio-api.service';
import { TaxData, TaxInputs, TYPE_COLORS } from '../../core/portfolio.models';
import { PortfolioStore } from '../../core/portfolio.store';
import { formatDay, formatMoney, formatQty, formatSignedMoney, signClass } from '../../shared/format.utils';

/**
 * Fiscalidad: estimate of the savings part of the Spanish income tax (IRPF) of one year, from the sales, fund
 * switches, crowdfunding and bank interest of the app, plus what the user types (dividends, withholdings, losses from
 * returns made before the app). Rules: back/src/tax-engine.ts; numbers: docs/04-calculos.md#fiscalidad.
 */
@Component({
  selector: 'app-tax-page',
  standalone: true,
  imports: [FormsModule],
  templateUrl: './tax-page.component.html',
  styleUrl: './tax-page.component.css'
})
export class TaxPageComponent {
  protected readonly store = inject(PortfolioStore);
  private readonly api = inject(PortfolioApi);

  protected readonly data = signal<TaxData | null>(null);
  protected readonly loading = signal(false);
  protected readonly error = signal('');
  protected readonly year = signal(new Date().getFullYear());
  protected readonly saving = signal(false);
  protected draft: TaxInputs | null = null;

  protected readonly fmt = { formatDay, formatMoney, formatQty, formatSignedMoney, signClass };
  protected readonly typeColors = TYPE_COLORS;

  constructor() {
    effect(() => {
      this.store.version();
      void this.load(this.year());
    });
  }

  private async load(year: number): Promise<void> {
    this.loading.set(true);
    this.error.set('');
    try {
      this.data.set(await this.api.tax(year));
    } catch {
      this.error.set('No se pudo calcular la fiscalidad.');
    } finally {
      this.loading.set(false);
    }
  }

  /** Width of each bracket bar: share of the base that falls in it. */
  protected readonly bracketMax = computed(() => Math.max(1, ...(this.data()?.brackets ?? []).map((b) => b.amountEur)));

  protected readonly closedYear = computed(() => this.year() < new Date().getFullYear());

  protected rate(r: number): string {
    return `${(r * 100).toFixed(r * 100 % 1 ? 1 : 0)} %`;
  }

  protected bracketLabel(b: { from: number; to: number | null }): string {
    const k = (n: number) => (n >= 1000 ? `${(n / 1000).toLocaleString('es-ES')} mil` : `${n}`);
    return b.to === null ? `más de ${k(b.from)} €` : `${k(b.from)} – ${k(b.to)} €`;
  }

  protected pendingLabel(kind: 'gp' | 'rcm'): string {
    return kind === 'gp' ? 'Pérdidas por ventas' : 'Rendimientos negativos';
  }

  protected years(): number[] {
    const list = this.data()?.years ?? [];
    return list.includes(this.year()) ? list : [...list, this.year()].sort();
  }

  protected edit(): void {
    const d = this.data();
    if (d) this.draft = { ...d.inputs };
  }

  protected async saveInputs(): Promise<void> {
    if (!this.draft) return;
    this.saving.set(true);
    try {
      await this.api.saveTaxInputs(this.year(), this.draft);
      this.draft = null;
      await this.load(this.year());
      this.store.toast('ok', 'Datos guardados');
    } catch (e: any) {
      this.store.toast('error', e?.error?.message ?? e?.error?.error ?? 'No se pudo guardar');
    } finally {
      this.saving.set(false);
    }
  }

  protected holding(from: string | null, to: string): string {
    if (!from) return '—';
    const days = Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
    return days >= 365 ? `${(days / 365).toFixed(1).replace('.', ',')} años` : `${days} días`;
  }
}
