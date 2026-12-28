import { DecimalPipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, ElementRef, OnDestroy, OnInit, ViewChild, ViewEncapsulation, computed, inject, signal } from '@angular/core';

import { MarcacionRemota, RemotoService } from './remoto.service';

interface Ubicacion {
  lat: number;
  lng: number;
  precision: number;
  /** Momento en que el GPS la entregó (ms). */
  ts: number;
}

/** Una ubicación más vieja que esto no sirve para marcar (se espera una nueva). */
const MAX_EDAD_UBICACION_MS = 2 * 60 * 1000;
/** Si marca de nuevo antes de esto, se le pregunta (evita la doble marcación por doble toque). */
const AVISO_REPETIDA_MS = 60 * 1000;
const ORDEN = ['Ingreso', 'Inicio de refrigerio', 'Fin de refrigerio', 'Salida'];

/**
 * Pestaña 10 · Marcación remota (fase 2: Angular con servicio y signals).
 * Cada marcación lleva una foto tomada en el momento con la cámara y la ubicación del GPS.
 * La hora la pone el servidor. No requiere validación de la jefatura.
 * Se enciende al abrir la pestaña y se apaga al salir (evento "huellero:tab" de cambiarTab).
 */
@Component({
  selector: '[app-remoto]',
  templateUrl: './remoto.component.html',
  imports: [DecimalPipe],
  encapsulation: ViewEncapsulation.None,
})
export class RemotoComponent implements OnInit, OnDestroy {
  private readonly servicio = inject(RemotoService);

  @ViewChild('video') private video?: ElementRef<HTMLVideoElement>;

  readonly camara = signal<'apagada' | 'pidiendo' | 'lista' | 'error'>('apagada');
  readonly errorCamara = signal('');
  readonly ubicacion = signal<Ubicacion | null>(null);
  readonly errorGps = signal('');
  readonly marcaciones = signal<MarcacionRemota[]>([]);
  readonly cargando = signal(false);
  readonly enviando = signal(false);
  readonly mensaje = signal<{ texto: string; tipo: 'ok' | 'error' } | null>(null);
  readonly ultimaFoto = signal<string | null>(null);
  readonly ahora = signal(Date.now());

  readonly ubicacionVigente = computed(() => {
    const u = this.ubicacion();
    return u && this.ahora() - u.ts <= MAX_EDAD_UBICACION_MS ? u : null;
  });
  readonly puedeMarcar = computed(() => this.camara() === 'lista' && !!this.ubicacionVigente() && !this.enviando());
  readonly siguiente = computed(() => {
    const n = this.marcaciones().length;
    return n < ORDEN.length ? `${n + 1}.ª marcación · ${ORDEN[n]}` : `${n + 1}.ª marcación`;
  });

  private stream: MediaStream | null = null;
  private idGps: number | null = null;
  private reloj: ReturnType<typeof setInterval> | null = null;
  private activa = false;

  private readonly alCambiarTab = (ev: Event) => {
    if ((ev as CustomEvent<string>).detail === 'remoto') void this.encender();
    else this.apagar();
  };

  ngOnInit(): void {
    window.addEventListener('huellero:tab', this.alCambiarTab);
  }

  ngOnDestroy(): void {
    window.removeEventListener('huellero:tab', this.alCambiarTab);
    this.apagar();
  }

  // ---------- encender / apagar cámara, GPS y reloj ----------
  private async encender(): Promise<void> {
    if (this.activa) return;
    this.activa = true;
    this.mensaje.set(null);
    this.ahora.set(Date.now());
    this.reloj = setInterval(() => this.ahora.set(Date.now()), 1000);
    this.iniciarGps();
    void this.cargarDelDia();
    await this.iniciarCamara();
  }

  private apagar(): void {
    if (!this.activa) return;
    this.activa = false;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    if (this.video) this.video.nativeElement.srcObject = null;
    if (this.idGps !== null) navigator.geolocation?.clearWatch(this.idGps);
    this.idGps = null;
    if (this.reloj) clearInterval(this.reloj);
    this.reloj = null;
    this.camara.set('apagada');
  }

  async iniciarCamara(): Promise<void> {
    this.errorCamara.set('');
    if (!navigator.mediaDevices?.getUserMedia) {
      this.camara.set('error');
      this.errorCamara.set('Este navegador no permite usar la cámara. Abre el enlace en Chrome o Safari actualizado.');
      return;
    }
    this.camara.set('pidiendo');
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });
      if (!this.activa) {
        this.stream.getTracks().forEach((t) => t.stop());
        this.stream = null;
        return;
      }
      const v = this.video?.nativeElement;
      if (!v) return;
      // Lista cuando el video ya tiene imagen (play() puede tardar o no resolverse en algunos celulares)
      v.onloadeddata = () => {
        if (this.activa && v.videoWidth) this.camara.set('lista');
      };
      v.srcObject = this.stream;
      void v.play().catch(() => undefined);
    } catch (e) {
      this.camara.set('error');
      const nombre = (e as DOMException)?.name;
      this.errorCamara.set(
        nombre === 'NotAllowedError'
          ? 'No diste permiso a la cámara. Toca el candado de la barra de direcciones, permite la cámara y vuelve a intentar.'
          : nombre === 'NotFoundError'
            ? 'No se encontró una cámara en este equipo.'
            : 'No se pudo encender la cámara. Cierra otras apps que la estén usando y vuelve a intentar.',
      );
    }
  }

  iniciarGps(): void {
    this.errorGps.set('');
    if (!navigator.geolocation) {
      this.errorGps.set('Este navegador no permite obtener la ubicación.');
      return;
    }
    if (this.idGps !== null) navigator.geolocation.clearWatch(this.idGps);
    this.idGps = navigator.geolocation.watchPosition(
      (p) => {
        this.errorGps.set('');
        this.ubicacion.set({ lat: p.coords.latitude, lng: p.coords.longitude, precision: p.coords.accuracy, ts: Date.now() });
      },
      (err) =>
        this.errorGps.set(
          err.code === err.PERMISSION_DENIED
            ? 'No diste permiso a la ubicación. Toca el candado de la barra de direcciones, permite la ubicación y vuelve a intentar.'
            : 'No se pudo obtener la ubicación. Activa el GPS del celular y vuelve a intentar.',
        ),
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 },
    );
  }

  // ---------- datos ----------
  private hoyIso(): string {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  async cargarDelDia(): Promise<void> {
    this.cargando.set(true);
    try {
      this.marcaciones.set(await this.servicio.misMarcaciones(this.hoyIso()));
    } catch (e) {
      // Sin el listado igual se puede marcar: solo se pierde la referencia de cuántas lleva.
      console.warn('⚠️ No se pudieron leer las marcaciones remotas del día.', e);
    } finally {
      this.cargando.set(false);
    }
  }

  // ---------- marcar ----------
  private tomarFoto(): Promise<Blob> {
    const v = this.video?.nativeElement;
    if (!v || !v.videoWidth) return Promise.reject(new Error('cámara sin imagen'));
    const ancho = Math.min(640, v.videoWidth);
    const alto = Math.round((v.videoHeight / v.videoWidth) * ancho);
    const c = document.createElement('canvas');
    c.width = ancho;
    c.height = alto;
    c.getContext('2d')!.drawImage(v, 0, 0, ancho, alto);
    return new Promise((ok, mal) => c.toBlob((b) => (b ? ok(b) : mal(new Error('no se pudo crear la foto'))), 'image/jpeg', 0.75));
  }

  async marcar(): Promise<void> {
    const u = this.ubicacionVigente();
    if (!this.puedeMarcar() || !u) return;
    const ultima = this.marcaciones().at(-1);
    if (ultima && Date.now() - new Date(ultima.fecha_servidor).getTime() < AVISO_REPETIDA_MS &&
        !confirm(`Ya marcaste a las ${this.hora(ultima.fecha_servidor)}. ¿Registrar otra marcación?`)) return;

    this.enviando.set(true);
    this.mensaje.set(null);
    try {
      const foto = await this.tomarFoto();
      const r = await this.servicio.registrar(foto, u.lat, u.lng, u.precision);
      const previa = this.ultimaFoto();
      if (previa) URL.revokeObjectURL(previa);
      this.ultimaFoto.set(URL.createObjectURL(foto));
      this.marcaciones.update((l) => [...l, r].sort((a, b) => String(a.fecha_servidor).localeCompare(String(b.fecha_servidor))));
      this.mensaje.set({ texto: `✅ Marcación registrada a las ${this.hora(r.fecha_servidor)}.`, tipo: 'ok' });
    } catch (e) {
      this.mensaje.set({ texto: this.textoError(e), tipo: 'error' });
    } finally {
      this.enviando.set(false);
    }
  }

  private textoError(e: unknown): string {
    if (e instanceof HttpErrorResponse) {
      if (e.status === 0) return '⚠️ Sin conexión. Revisa tus datos o WiFi y vuelve a marcar.';
      if (e.status === 401) return '⚠️ Tu sesión venció. Cierra sesión y vuelve a entrar.';
      if (e.status === 403) return '⚠️ Tu usuario no tiene permiso para marcar a distancia. Avisa a RRHH.';
      if (e.status === 404) return '⚠️ La marcación remota aún no está habilitada en el servidor. Avisa a Sistemas.';
      // Django de Jairo: { detail: "Datos inválidos en …: <motivo>", errores: { detail | campo: "<motivo>" } }
      const err = e.error && typeof e.error === 'object' ? e.error : null;
      const errores = err && err.errores && typeof err.errores === 'object' ? err.errores : null;
      const det = errores ? Object.values(errores).flat().join(' ') : err ? String(err.detail || '') : '';
      return det ? `⚠️ No se registró la marcación: ${det}` : `⚠️ No se registró la marcación (HTTP ${e.status}). Vuelve a intentar.`;
    }
    return '⚠️ No se pudo tomar la foto. Revisa la cámara y vuelve a intentar.';
  }

  // ---------- formato ----------
  hora(iso: string): string {
    const d = new Date(iso);
    return isNaN(d.getTime()) ? String(iso || '') : d.toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  }

  relojTexto(): string {
    return new Date(this.ahora()).toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
  }

  fechaTexto(): string {
    return new Date(this.ahora()).toLocaleDateString('es-PE', { weekday: 'long', day: 'numeric', month: 'long' });
  }

  etiqueta(i: number): string {
    return ORDEN[i] ?? `Marcación ${i + 1}`;
  }

  mapa(m: { lat: number; lng: number }): string {
    return `https://www.google.com/maps?q=${m.lat.toFixed(6)},${m.lng.toFixed(6)}`;
  }
}
