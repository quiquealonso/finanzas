import { Component, computed, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { PortfolioApi } from '../../core/portfolio-api.service';
import { PortfolioStore } from '../../core/portfolio.store';
import { SpendCategory, SpendRule } from '../../core/portfolio.models';
import { ConfirmService } from '../../shared/confirm-dialog.component';

const KIND_LABEL: Record<SpendCategory['kind'], string> = { expense: 'Gastos', income: 'Ingresos', internal: 'No cuenta (traspasos, inversión)' };
const PALETTE = ['#0ea5e9', '#f97316', '#a855f7', '#16a34a', '#ef4444', '#eab308', '#14b8a6', '#ec4899', '#6366f1', '#64748b'];

/**
 * Gastos → «Categorías y reglas»: the app's categories, the user's own ones (spend_categories) and the rules
 * «lo que contenga X → categoría» (spend_rules). Order when classifying: the user's rules, own accounts, the app's
 * rules by merchant, «Otros» (back/src/banking.ts → classify).
 */
@Component({
  selector: 'app-spend-categories-dialog',
  standalone: true,
  imports: [FormsModule],
  template: `
    <div class="dialog-backdrop" (click)="closed.emit(changed)">
      <div class="dialog cats" role="dialog" aria-modal="true" (click)="$event.stopPropagation()">
        <div class="dialog-head">
          <h2>Categorías y reglas</h2>
          <button type="button" class="btn sm link" (click)="closed.emit(changed)">Cerrar</button>
        </div>
        <p class="faint small">
          Cada movimiento se clasifica así: primero <strong>tus reglas</strong>, luego los traspasos entre tus cuentas, luego
          las reglas de la app por comercio (Mercadona → Supermercado…) y, si nada encaja, «Otros». Lo que cambias a mano en la
          tabla no se toca nunca.
        </p>

        <div class="tabs">
          <button type="button" [class.on]="tab() === 'rules'" (click)="tab.set('rules')">Reglas ({{ rules().length }})</button>
          <button type="button" [class.on]="tab() === 'cats'" (click)="tab.set('cats')">Categorías ({{ categories().length }})</button>
        </div>

        @if (tab() === 'rules') {
          <form class="add" (ngSubmit)="addRule()">
            <span class="small">Si el concepto contiene</span>
            <input type="text" name="pattern" [(ngModel)]="pattern" placeholder="p. ej. GIMNASIO SOL" />
            <span class="small">→</span>
            <select name="ruleCat" [(ngModel)]="ruleCat">
              <option value="" disabled>Elige la categoría</option>
              @for (g of groups(); track g.kind) {
                <optgroup [label]="g.label">@for (c of g.list; track c.code) { <option [value]="c.code">{{ c.name }}</option> }</optgroup>
              }
            </select>
            <button type="submit" class="btn sm primary" [disabled]="busy() || pattern.trim().length < 3 || !ruleCat">Añadir regla</button>
          </form>
          <ul class="list">
            @for (r of rules(); track r.id) {
              <li>
                <span class="dot" [style.background]="cat(r.category)?.color ?? '#94a3b8'"></span>
                <span class="pat">«{{ r.pattern }}»</span>
                <span class="faint">→</span>
                <span class="grow">{{ cat(r.category)?.name ?? r.category }}</span>
                <span class="faint small">{{ r.movements }} mov.</span>
                <button type="button" class="btn sm link" (click)="deleteRule(r)" [disabled]="busy()">Quitar</button>
              </li>
            } @empty {
              <li class="faint small">Sin reglas todavía. También se crean al cambiar la categoría de un movimiento y pulsar «Sí, recordar».</li>
            }
          </ul>
        } @else {
          <form class="add" (ngSubmit)="addCategory()">
            <input type="color" name="color" [(ngModel)]="color" title="Color" />
            <input type="text" name="name" [(ngModel)]="name" placeholder="Nueva categoría (p. ej. Mascotas)" />
            <select name="kind" [(ngModel)]="kind">
              <option value="expense">Gasto</option>
              <option value="income">Ingreso</option>
              <option value="internal">No cuenta</option>
            </select>
            <button type="submit" class="btn sm primary" [disabled]="busy() || name.trim().length < 2">Crear</button>
          </form>
          @for (g of groups(); track g.kind) {
            <h3 class="small faint">{{ g.label }}</h3>
            <ul class="list">
              @for (c of g.list; track c.code) {
                <li>
                  <span class="dot" [style.background]="c.color"></span>
                  <span class="grow">{{ c.name }}</span>
                  @if (c.own) {
                    <span class="tag">Tuya</span>
                    <button type="button" class="btn sm link" (click)="deleteCategory(c)" [disabled]="busy()">Borrar</button>
                  } @else {
                    <span class="faint small">de la app</span>
                  }
                </li>
              }
            </ul>
          }
        }
      </div>
    </div>
  `,
  styles: `
    .dialog.cats { width: min(640px, calc(100vw - 32px)); display: flex; flex-direction: column; gap: 10px; max-height: 86vh; overflow-y: auto; }
    .dialog-head { display: flex; justify-content: space-between; align-items: center; }
    .tabs { display: inline-flex; border: 1px solid var(--border); border-radius: var(--radius-sm); overflow: hidden; align-self: flex-start; }
    .tabs button { border: 0; background: var(--surface); color: var(--text-2); font: inherit; font-size: 13px; height: 32px; padding: 0 14px; cursor: pointer; }
    .tabs button + button { border-left: 1px solid var(--border); }
    .tabs button.on { background: var(--accent-soft); color: var(--accent-text); font-weight: 600; }
    .add { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; padding: 10px; border: 1px dashed var(--border); border-radius: 10px; }
    .add input[type='text'] { flex: 1; min-width: 160px; height: 32px; }
    @media (max-width: 720px) { .add select { width: 100%; } .add input[type='text'] { min-width: 0; } }
    .add select { width: auto; height: 32px; }
    .add input[type='color'] { width: 36px; height: 32px; padding: 2px; }
    h3 { margin: 6px 0 0; font-weight: 600; }
    .list { list-style: none; margin: 0; padding: 0; }
    .list li { display: flex; align-items: center; gap: 8px; padding: 7px 4px; border-bottom: 1px solid var(--border); font-size: 13.5px; }
    .dot { width: 10px; height: 10px; border-radius: 50%; flex: none; }
    .pat { font-family: var(--mono); font-size: 12.5px; }
    .grow { flex: 1; }
    .tag { font-size: 11px; padding: 2px 8px; border-radius: 999px; background: var(--accent-soft); color: var(--accent-text); }
  `,
})
export class SpendCategoriesDialogComponent {
  private readonly api = inject(PortfolioApi);
  private readonly store = inject(PortfolioStore);
  private readonly confirm = inject(ConfirmService);

  readonly categories = input.required<SpendCategory[]>();
  /** true: something changed (categories or classification): the page reloads. */
  readonly closed = output<boolean>();

  protected readonly tab = signal<'rules' | 'cats'>('rules');
  protected readonly rules = signal<SpendRule[]>([]);
  protected readonly busy = signal(false);
  protected changed = false;
  protected pattern = '';
  protected ruleCat = '';
  protected name = '';
  protected kind: SpendCategory['kind'] = 'expense';
  protected color = PALETTE[Math.floor(Math.random() * PALETTE.length)];
  /** Categories created here, shown before the page reloads. */
  private readonly added = signal<SpendCategory[]>([]);
  private readonly removed = signal<string[]>([]);

  private readonly all = computed(() => [...this.categories(), ...this.added()].filter((c) => !this.removed().includes(c.code)));
  protected readonly groups = computed(() =>
    (['expense', 'income', 'internal'] as const).map((kind) => ({ kind, label: KIND_LABEL[kind], list: this.all().filter((c) => c.kind === kind) })).filter((g) => g.list.length));

  constructor() {
    void this.loadRules();
  }

  protected cat(code: string): SpendCategory | undefined {
    return this.all().find((c) => c.code === code);
  }

  private async loadRules(): Promise<void> {
    try {
      this.rules.set((await this.api.bankingRules()).rules);
    } catch (e) {
      this.store.error(e, 'No se pudieron leer las reglas.');
    }
  }

  private async run(action: () => Promise<unknown>, ok: string): Promise<void> {
    this.busy.set(true);
    try {
      await action();
      this.changed = true;
      this.store.toast('ok', ok);
      await this.loadRules();
    } catch (e) {
      this.store.error(e);
    } finally {
      this.busy.set(false);
    }
  }

  protected addRule(): Promise<void> {
    const pattern = this.pattern.trim();
    return this.run(async () => {
      await this.api.bankingAddRule(pattern, this.ruleCat);
      this.pattern = '';
    }, `Regla guardada: «${pattern}» → ${this.cat(this.ruleCat)?.name}. Reclasificados los movimientos automáticos.`);
  }

  protected async deleteRule(r: SpendRule): Promise<void> {
    if (!(await this.confirm.ask(`¿Quitar la regla «${r.pattern}»? Sus movimientos vuelven a clasificarse solos (los cambiados a mano se quedan).`, { ok: 'Quitar', danger: true }))) return;
    await this.run(() => this.api.bankingDeleteRule(r.id), 'Regla quitada.');
  }

  protected addCategory(): Promise<void> {
    const name = this.name.trim();
    return this.run(async () => {
      const c = await this.api.bankingAddCategory({ name, kind: this.kind, color: this.color });
      this.added.update((l) => [...l, c]);
      this.name = '';
      this.color = PALETTE[(PALETTE.indexOf(this.color) + 1) % PALETTE.length];
      this.ruleCat = c.code;
    }, `Categoría «${name}» creada. Ponla a mano en un movimiento o crea una regla.`);
  }

  protected async deleteCategory(c: SpendCategory): Promise<void> {
    if (!(await this.confirm.ask(`¿Borrar la categoría «${c.name}»? Se quitan sus reglas y sus movimientos vuelven a clasificarse solos.`))) return;
    await this.run(async () => {
      await this.api.bankingDeleteCategory(c.code);
      this.removed.update((l) => [...l, c.code]);
    }, `Categoría «${c.name}» borrada.`);
  }
}
