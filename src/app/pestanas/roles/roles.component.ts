import { Component, OnDestroy, OnInit, ViewEncapsulation, computed, inject, signal } from '@angular/core';

import { GRUPOS_HUELLERO, GrupoDjango, RolesService, UsuarioDjango } from './roles.service';

interface BloqueRol {
  nombre: string;
  efecto: string;
  grupo: GrupoDjango | null;
  miembros: UsuarioDjango[];
}

/**
 * Pestaña 9 · Roles (fase 2: Angular con servicio y signals, sin huellero-legacy.js).
 * Solo administradores: la muestra/oculta la clase .solo-admin. Carga al abrir la pestaña
 * (evento "huellero:roles" que dispara cambiarTab en el script legacy).
 */
@Component({
  selector: '[app-roles]',
  templateUrl: './roles.component.html',
  encapsulation: ViewEncapsulation.None,
})
export class RolesComponent implements OnInit, OnDestroy {
  private readonly servicio = inject(RolesService);

  readonly cargando = signal(false);
  readonly guardando = signal(false);
  readonly mensaje = signal<{ texto: string; tipo: 'ok' | 'error' } | null>(null);
  readonly grupos = signal<GrupoDjango[]>([]);
  readonly usuarios = signal<UsuarioDjango[]>([]);
  readonly seleccion = signal<Record<string, string>>({});

  readonly bloques = computed<BloqueRol[]>(() =>
    GRUPOS_HUELLERO.map((r) => {
      const grupo = this.grupos().find((g) => g.name.trim().toLowerCase() === r.nombre.toLowerCase()) ?? null;
      const miembros = grupo
        ? this.usuarios()
            .filter((u) => u.grupos.includes(grupo.id))
            .sort((a, b) => this.nombre(a).localeCompare(this.nombre(b)))
        : [];
      return { ...r, grupo, miembros };
    }),
  );

  readonly faltantes = computed(() => this.bloques().filter((b) => !b.grupo).map((b) => b.nombre));

  readonly activos = computed(() =>
    this.usuarios()
      .filter((u) => u.is_active !== false)
      .sort((a, b) => this.nombre(a).localeCompare(this.nombre(b))),
  );

  private readonly alAbrir = () => void this.cargar();

  ngOnInit(): void {
    window.addEventListener('huellero:roles', this.alAbrir);
  }

  ngOnDestroy(): void {
    window.removeEventListener('huellero:roles', this.alAbrir);
  }

  nombre(u: UsuarioDjango): string {
    const n = `${u.first_name || ''} ${u.last_name || ''}`.trim();
    return n || u.username;
  }

  candidatos(b: BloqueRol): UsuarioDjango[] {
    return b.grupo ? this.activos().filter((u) => !u.grupos.includes(b.grupo!.id)) : [];
  }

  elegir(rol: string, valor: string): void {
    this.seleccion.update((s) => ({ ...s, [rol]: valor }));
  }

  async cargar(): Promise<void> {
    this.cargando.set(true);
    this.mensaje.set(null);
    try {
      const [grupos, usuarios] = await Promise.all([this.servicio.listarGrupos(), this.servicio.listarUsuarios()]);
      this.grupos.set(grupos);
      this.usuarios.set(usuarios);
    } catch (e) {
      this.error('No se pudieron leer los grupos o usuarios de Django. ¿Tu usuario tiene permiso para verlos?', e);
    } finally {
      this.cargando.set(false);
    }
  }

  async crearFaltantes(): Promise<void> {
    await this.guardar(async () => {
      for (const nombre of this.faltantes()) {
        const g = await this.servicio.crearGrupo(nombre);
        this.grupos.update((l) => [...l, g]);
      }
      return 'Grupos creados.';
    });
  }

  async agregar(b: BloqueRol): Promise<void> {
    const id = Number(this.seleccion()[b.nombre]);
    const u = this.usuarios().find((x) => x.id === id);
    if (!b.grupo || !u) return;
    await this.guardar(async () => {
      await this.actualizar(u, b.grupo!, true);
      this.elegir(b.nombre, '');
      return `${this.nombre(u)} ahora está en ${b.nombre}. Verá el cambio al volver a iniciar sesión.`;
    });
  }

  async quitar(b: BloqueRol, u: UsuarioDjango): Promise<void> {
    if (!b.grupo) return;
    const propio = this.usuarioSesion() === u.username.toLowerCase();
    const aviso = propio
      ? `Vas a quitarte a ti mismo de ${b.nombre}. Si es tu único acceso de administrador, ya no podrás volver a esta pestaña. ¿Continuar?`
      : `¿Quitar a ${this.nombre(u)} de ${b.nombre}?`;
    if (!confirm(aviso)) return;
    await this.guardar(async () => {
      await this.actualizar(u, b.grupo!, false);
      return `${this.nombre(u)} ya no está en ${b.nombre}. Verá el cambio al volver a iniciar sesión.`;
    });
  }

  private async actualizar(u: UsuarioDjango, g: GrupoDjango, agregar: boolean): Promise<void> {
    const grupos = await this.servicio.cambiarGrupo(u.id, g.id, agregar);
    this.usuarios.update((l) => l.map((x) => (x.id === u.id ? { ...x, grupos } : x)));
  }

  private async guardar(accion: () => Promise<string>): Promise<void> {
    this.guardando.set(true);
    this.mensaje.set(null);
    try {
      this.mensaje.set({ texto: await accion(), tipo: 'ok' });
    } catch (e) {
      this.error('No se pudo guardar en Django. ¿Tu usuario tiene permiso para cambiar grupos y usuarios?', e);
    } finally {
      this.guardando.set(false);
    }
  }

  private error(texto: string, e: unknown): void {
    console.warn('⚠️ Roles:', e);
    this.mensaje.set({ texto, tipo: 'error' });
  }

  private usuarioSesion(): string {
    try {
      return String(JSON.parse(sessionStorage.getItem('huellero_sesion') || 'null')?.sesion?.username || '').toLowerCase();
    } catch {
      return '';
    }
  }
}
