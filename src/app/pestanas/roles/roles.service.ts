import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';

import { environment } from '../../../environments/environment';

export interface GrupoDjango {
  id: number;
  name: string;
}

export interface UsuarioDjango {
  id: number;
  username: string;
  first_name: string;
  last_name: string;
  is_active?: boolean;
  /** IDs de sus grupos (Django los entrega como enlaces; aquí ya vienen convertidos). */
  grupos: number[];
}

interface Pagina<T> {
  results?: T[];
  next?: string | null;
}

/** Grupos de Django que usa el Huellero. Los nombres deben coincidir con huellero-legacy.js. */
export const GRUPOS_HUELLERO = [
  { nombre: 'Huellero', efecto: 'Puede entrar al Huellero y leer los datos de su jefatura.' },
  { nombre: 'Huellero Admin', efecto: 'Administrador: ve y edita a todos los colaboradores.' },
  { nombre: 'Huellero Emergencias', efecto: 'Puede publicar el cronograma de la pestaña 8.' },
  { nombre: 'Huellero Remoto', efecto: 'Marca a distancia con foto y ubicación (pestaña 10). Si no es jefe ni admin, solo ve esa pestaña.' },
];

/** Grupos y usuarios de Django (pestaña Roles). Usa el token de la sesión del Huellero. */
@Injectable({ providedIn: 'root' })
export class RolesService {
  private readonly http = inject(HttpClient);
  private readonly api = (environment.apiUrl || location.origin).replace(/\/+$/, '');

  private headers(): HttpHeaders {
    let token = '';
    try {
      token = JSON.parse(sessionStorage.getItem('huellero_sesion') || 'null')?.token || '';
    } catch {
      token = '';
    }
    return new HttpHeaders({ Authorization: `Bearer ${token}`, Accept: 'application/json' });
  }

  /** Django arma "next" con su propia dirección: se reescribe hacia la API de la app. */
  private haciaApi(url: string): string {
    const u = new URL(url, location.href);
    // En la nube el enlace ya viene con /cloud: no se repite
    const prefijo = new URL(this.api, location.href).pathname.replace(/\/+$/, '');
    const ruta = prefijo && u.pathname.startsWith(prefijo + '/') ? u.pathname.slice(prefijo.length) : u.pathname;
    return this.api + ruta + u.search;
  }

  private async leerTodo<T>(endpoint: string): Promise<T[]> {
    let url: string | null = `${this.api}/${endpoint}/?format=json`;
    const todo: T[] = [];
    while (url) {
      const data: T[] | Pagina<T> = await firstValueFrom(this.http.get<T[] | Pagina<T>>(url, { headers: this.headers() }));
      if (Array.isArray(data)) {
        todo.push(...data);
        break;
      }
      todo.push(...(data.results ?? []));
      url = data.next ? this.haciaApi(data.next) : null;
    }
    return todo;
  }

  private static idGrupo(g: unknown): number {
    if (g && typeof g === 'object') return Number((g as { id?: number }).id);
    const m = String(g).match(/groups\/(\d+)/);
    return Number(m ? m[1] : g);
  }

  private urlGrupo(id: number): string {
    return `${this.api}/groups/${id}/`;
  }

  listarGrupos(): Promise<GrupoDjango[]> {
    return this.leerTodo<GrupoDjango>('groups');
  }

  async listarUsuarios(): Promise<UsuarioDjango[]> {
    const lista = await this.leerTodo<Omit<UsuarioDjango, 'grupos'> & { groups?: unknown[] }>('users');
    return lista.map(({ groups, ...u }) => ({ ...u, grupos: (groups ?? []).map(RolesService.idGrupo) }));
  }

  crearGrupo(nombre: string): Promise<GrupoDjango> {
    return firstValueFrom(this.http.post<GrupoDjango>(`${this.api}/groups/?format=json`, { name: nombre }, { headers: this.headers() }));
  }

  /**
   * Agrega o quita un grupo. Vuelve a leer al usuario justo antes de guardar, para no
   * pisar grupos de otras aplicaciones que alguien haya cambiado mientras tanto.
   */
  async cambiarGrupo(usuarioId: number, grupoId: number, agregar: boolean): Promise<number[]> {
    const url = `${this.api}/users/${usuarioId}/?format=json`;
    const actual = await firstValueFrom(this.http.get<{ groups?: unknown[] }>(url, { headers: this.headers() }));
    const ids = (actual.groups ?? []).map(RolesService.idGrupo).filter((id) => id !== grupoId);
    if (agregar) ids.push(grupoId);
    const guardado = await firstValueFrom(
      this.http.patch<{ groups?: unknown[] }>(url, { groups: ids.map((id) => this.urlGrupo(id)) }, { headers: this.headers() }),
    );
    return (guardado.groups ?? []).map(RolesService.idGrupo);
  }
}
