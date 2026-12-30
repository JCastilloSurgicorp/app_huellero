import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';

import { environment } from '../../../environments/environment';

/** Una marcación remota tal como la devuelve Django (HU_MarcacionRemota). */
export interface MarcacionRemota {
  id: number;
  /** Fecha y hora del SERVIDOR al recibir la marcación (ISO). Nunca la del celular. */
  fecha_servidor: string;
  latitud?: number | string | null;
  longitud?: number | string | null;
  precision?: number | string | null;
  /** URL de la foto (SharePoint: adj_huellero/<año>/<mes>/). */
  foto?: string | null;
  /** Usuario que marcó (siempre el de la sesión). Puede llegar como id, username o enlace. */
  usuario?: unknown;
  nombre_usuario?: string | null;
}

interface Pagina<T> {
  results?: T[];
  next?: string | null;
}

/** Tope de páginas al leer la lista (quien tiene view_hu_marcacionremota recibe las de todos). */
const MAX_PAGINAS = 20;
/** En supervisión se leen más páginas (varios días de varias personas). */
const MAX_PAGINAS_SUPERVISION = 100;

/**
 * Marcación remota con foto y ubicación (pestaña 10). API de Jairo:
 *   POST /HU_MarcacionRemota/   multipart: latitud, longitud, precision, foto
 *        → Django pone el usuario de la sesión y la hora del servidor, guarda la foto en SharePoint
 *          y recalcula el día del colaborador junto con las marcas del ZKTeco.
 *   GET  /HU_MarcacionRemota/   sin view_hu_marcacionremota solo las propias; con él, todas
 *        (por eso aquí se filtran por usuario y por día).
 */
@Injectable({ providedIn: 'root' })
export class RemotoService {
  private readonly http = inject(HttpClient);
  private readonly api = (environment.apiUrl || location.origin).replace(/\/+$/, '');

  private sesion(): { token?: string; sesion?: { userId?: number; username?: string; nombre?: string } } {
    try {
      return JSON.parse(sessionStorage.getItem('huellero_sesion') || 'null') || {};
    } catch {
      return {};
    }
  }

  private headers(): HttpHeaders {
    // Sin Content-Type: con FormData el navegador pone el multipart con su "boundary".
    return new HttpHeaders({ Authorization: `Bearer ${this.sesion().token || ''}`, Accept: 'application/json' });
  }

  /** Django arma "next" con su propia dirección: se reescribe hacia la API de la app. */
  private haciaApi(url: string): string {
    const u = new URL(url, location.href);
    // En la nube el enlace ya viene con /cloud: no se repite
    const prefijo = new URL(this.api, location.href).pathname.replace(/\/+$/, '');
    const ruta = prefijo && u.pathname.startsWith(prefijo + '/') ? u.pathname.slice(prefijo.length) : u.pathname;
    return this.api + ruta + u.search;
  }

  private static fechaLocal(iso: string): string {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso || '').slice(0, 10);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  /** ¿La marcación es del usuario de la sesión? (usuario puede venir como id, username, enlace u objeto) */
  private esMia(m: MarcacionRemota): boolean {
    const s = this.sesion().sesion || {};
    const u = m.usuario as { id?: number; username?: string } | string | number | null | undefined;
    const valores = [
      typeof u === 'object' && u ? u.id : u,
      typeof u === 'object' && u ? u.username : null,
      String(u ?? '').match(/users\/(\d+)/)?.[1],
    ].map((x) => String(x ?? '').toLowerCase());
    if (s.userId != null && valores.includes(String(s.userId))) return true;
    if (s.username && valores.includes(s.username.toLowerCase())) return true;
    const n = String(m.nombre_usuario || '').toLowerCase();
    return !!n && (n === String(s.username || '').toLowerCase() || n === String(s.nombre || '').toLowerCase());
  }

  async misMarcaciones(fechaIso: string): Promise<MarcacionRemota[]> {
    const s = this.sesion().sesion || {};
    // Filtros por si el backend los acepta; si no, se ignoran y se filtra aquí igual
    let url: string | null =
      `${this.api}/HU_MarcacionRemota/?format=json&fecha=${encodeURIComponent(fechaIso)}` +
      (s.userId != null ? `&usuario=${s.userId}` : '');
    const todas: MarcacionRemota[] = [];
    for (let i = 0; url && i < MAX_PAGINAS; i++) {
      const data: MarcacionRemota[] | Pagina<MarcacionRemota> = await firstValueFrom(
        this.http.get<MarcacionRemota[] | Pagina<MarcacionRemota>>(url, { headers: this.headers() }),
      );
      if (Array.isArray(data)) {
        todas.push(...data);
        break;
      }
      todas.push(...(data.results ?? []));
      url = data.next ? this.haciaApi(data.next) : null;
    }
    return todas
      .filter((m) => RemotoService.fechaLocal(m.fecha_servidor) === fechaIso && this.esMia(m))
      .sort((a, b) => String(a.fecha_servidor).localeCompare(String(b.fecha_servidor)));
  }

  /**
   * Todas las marcaciones remotas entre dos fechas (pestaña 11 · Supervisión remota).
   * Django solo entrega las de todos a quien tiene view_hu_marcacionremota; sin él, solo las propias.
   */
  async listar(desdeIso: string, hastaIso: string): Promise<MarcacionRemota[]> {
    let url: string | null =
      `${this.api}/HU_MarcacionRemota/?format=json&fecha_desde=${encodeURIComponent(desdeIso)}&fecha_hasta=${encodeURIComponent(hastaIso)}`;
    const todas: MarcacionRemota[] = [];
    for (let i = 0; url && i < MAX_PAGINAS_SUPERVISION; i++) {
      const data: MarcacionRemota[] | Pagina<MarcacionRemota> = await firstValueFrom(
        this.http.get<MarcacionRemota[] | Pagina<MarcacionRemota>>(url, { headers: this.headers() }),
      );
      if (Array.isArray(data)) {
        todas.push(...data);
        break;
      }
      todas.push(...(data.results ?? []));
      url = data.next ? this.haciaApi(data.next) : null;
    }
    return todas
      .filter((m) => {
        const f = RemotoService.fechaLocal(m.fecha_servidor);
        return f >= desdeIso && f <= hastaIso;
      })
      .sort((a, b) => String(b.fecha_servidor).localeCompare(String(a.fecha_servidor)));
  }

  /** ¿La marcación es del usuario de la sesión? (para avisar si falta el permiso de ver todas) */
  esPropia(m: MarcacionRemota): boolean {
    return this.esMia(m);
  }

  registrar(foto: Blob, latitud: number, longitud: number, precision: number): Promise<MarcacionRemota> {
    const fd = new FormData();
    fd.append('foto', foto, 'marcacion.jpg');
    // 6 decimales: DecimalField(9, 6) en Django
    fd.append('latitud', latitud.toFixed(6));
    fd.append('longitud', longitud.toFixed(6));
    // DecimalField(10, 2): metros con 2 decimales como máximo
    fd.append('precision', precision.toFixed(2));
    return firstValueFrom(this.http.post<MarcacionRemota>(`${this.api}/HU_MarcacionRemota/?format=json`, fd, { headers: this.headers() }));
  }
}
