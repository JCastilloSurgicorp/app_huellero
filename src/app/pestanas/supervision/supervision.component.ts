import { DecimalPipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, OnDestroy, OnInit, ViewEncapsulation, computed, inject, signal } from '@angular/core';

import { MarcacionRemota, RemotoService } from '../remoto/remoto.service';

const ORDEN = ['Ingreso', 'Inicio de refrigerio', 'Fin de refrigerio', 'Salida'];

export interface FilaSupervision {
  m: MarcacionRemota;
  persona: string;
  fecha: string;
  hora: string;
  /** N.º de la marcación de esa persona en ese día (1 = primera). */
  numero: number;
  etiqueta: string;
  lat: number | null;
  lng: number | null;
  precision: number | null;
  calidad: 'buena' | 'regular' | 'baja' | 'sin';
}

/**
 * Pestaña 11 · Supervisión remota (solo administradores).
 * Lista las marcaciones a distancia con foto, ubicación y precisión del GPS. Es solo de consulta:
 * la marcación remota no pasa por validación de la jefatura (lo que corresponda sigue yendo a "Por Validar").
 */
@Component({
  selector: '[app-supervision]',
  templateUrl: './supervision.component.html',
  imports: [DecimalPipe],
  encapsulation: ViewEncapsulation.None,
})
export class SupervisionComponent implements OnInit, OnDestroy {
  private readonly servicio = inject(RemotoService);

  readonly desde = signal(SupervisionComponent.hoy());
  readonly hasta = signal(SupervisionComponent.hoy());
  readonly persona = signal('');
  readonly cargando = signal(false);
  readonly error = signal('');
  readonly marcaciones = signal<MarcacionRemota[]>([]);
  readonly cargada = signal(false);
  readonly fotoGrande = signal<FilaSupervision | null>(null);

  readonly filasTodas = computed<FilaSupervision[]>(() => {
    const lista = this.marcaciones().map((m) => this.aFila(m));
    // Número de marcación del día por persona, en orden de hora
    const grupos = new Map<string, FilaSupervision[]>();
    lista.forEach((f) => {
      const k = `${f.persona}|${f.fecha}`;
      if (!grupos.has(k)) grupos.set(k, []);
      grupos.get(k)!.push(f);
    });
    grupos.forEach((fs) => {
      fs.sort((a, b) => String(a.m.fecha_servidor).localeCompare(String(b.m.fecha_servidor)));
      fs.forEach((f, i) => {
        f.numero = i + 1;
        f.etiqueta = ORDEN[i] ?? `${i + 1}.ª marcación`;
      });
    });
    return lista;
  });
  readonly personas = computed(() => [...new Set(this.filasTodas().map((f) => f.persona))].sort((a, b) => a.localeCompare(b)));
  readonly filas = computed(() => {
    const p = this.persona();
    return p ? this.filasTodas().filter((f) => f.persona === p) : this.filasTodas();
  });
  readonly resumen = computed(() => {
    const fs = this.filas();
    return {
      total: fs.length,
      personas: new Set(fs.map((f) => f.persona)).size,
      baja: fs.filter((f) => f.calidad === 'baja' || f.calidad === 'sin').length,
    };
  });
  /** Si todo lo que llega es del propio usuario, puede faltar el permiso view_hu_marcacionremota. */
  readonly soloPropias = computed(() => {
    const ms = this.marcaciones();
    return ms.length > 0 && ms.every((m) => this.servicio.esPropia(m));
  });

  private readonly alCambiarTab = (ev: Event) => {
    if ((ev as CustomEvent<string>).detail === 'supervision' && !this.cargada()) void this.cargar();
  };

  ngOnInit(): void {
    window.addEventListener('huellero:tab', this.alCambiarTab);
  }

  ngOnDestroy(): void {
    window.removeEventListener('huellero:tab', this.alCambiarTab);
  }

  static hoy(): string {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  cambiarDesde(v: string): void {
    this.desde.set(v);
    if (this.hasta() < v) this.hasta.set(v);
    void this.cargar();
  }

  cambiarHasta(v: string): void {
    this.hasta.set(v);
    if (this.desde() > v) this.desde.set(v);
    void this.cargar();
  }

  async cargar(): Promise<void> {
    this.cargando.set(true);
    this.error.set('');
    try {
      this.marcaciones.set(await this.servicio.listar(this.desde(), this.hasta()));
      this.cargada.set(true);
      if (this.persona() && !this.personas().includes(this.persona())) this.persona.set('');
    } catch (e) {
      const st = e instanceof HttpErrorResponse ? e.status : -1;
      this.error.set(
        st === 0 ? 'Sin conexión con el servidor. Revisa la red y vuelve a intentar.'
        : st === 401 ? 'Tu sesión venció. Cierra sesión y vuelve a entrar.'
        : st === 403 ? 'Tu usuario no tiene permiso para ver las marcaciones remotas (view_hu_marcacionremota).'
        : 'No se pudieron leer las marcaciones remotas.',
      );
    } finally {
      this.cargando.set(false);
    }
  }

  mapa(f: FilaSupervision): string {
    return `https://www.google.com/maps?q=${f.lat},${f.lng}`;
  }

  private aFila(m: MarcacionRemota): FilaSupervision {
    const d = new Date(m.fecha_servidor);
    const num = (x: unknown) => (x === null || x === undefined || x === '' || isNaN(Number(x)) ? null : Number(x));
    const precision = num(m.precision);
    const lat = num(m.latitud);
    const lng = num(m.longitud);
    return {
      m,
      persona: String(m.nombre_usuario || m.usuario || '—'),
      fecha: isNaN(d.getTime()) ? String(m.fecha_servidor).slice(0, 10)
        : d.toLocaleDateString('es-PE', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' }),
      hora: isNaN(d.getTime()) ? '' : d.toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }),
      numero: 1,
      etiqueta: ORDEN[0],
      lat,
      lng,
      precision,
      calidad: lat === null || lng === null || precision === null ? 'sin' : precision <= 50 ? 'buena' : precision <= 150 ? 'regular' : 'baja',
    };
  }
}
