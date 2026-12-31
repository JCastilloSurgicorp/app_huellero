// Lógica del Huellero RRHH (fase 1 de la migración a Angular).
//
// Es el script de ABRIR_APLICATIVO_RRHH.html casi sin cambios: trabaja directo sobre el DOM que
// renderizan los componentes. Las plantillas llaman a estas funciones desde onclick/onchange,
// por eso se exponen en window al final. En la fase 2 cada pestaña pasa a su componente/servicio.
//
// Cambios respecto al HTML original:
//   - API_URL llega desde src/environments (antes window.HUELLERO_CONFIG inyectado por nginx).
//   - Sin datos del personal en el código: permisos especiales y visibilidad por usuario vienen de
//     Django (/HU_EmpleadoBiometrico/me/) y se quitó el mapa DNI → Razón Social.
//   - Los mensajes de error ya no muestran la IP interna del servidor.
//   - emeSeleccionarPeriodo(): el select de periodo ya no asigna una variable interna.
/* eslint-disable */
import { guardarEnCache, leerDeCache } from './cache-catalogos.js';

let iniciado = false;

export function iniciarHuellero({ apiUrl }) {
  if (iniciado) return;
  iniciado = true;
    // La URL de la API llega desde src/environments (vacía = mismo dominio desde el que se abre la app).
    const API_URL = (apiUrl || location.origin).replace(/\/+$/, '');
    // Django arma los enlaces de paginación ("next") con su propia dirección; se reescriben hacia API_URL.
    // En la nube ya vienen con /cloud: no se repite.
    const PREFIJO_API = new URL(API_URL, location.href).pathname.replace(/\/+$/, '');
    function urlHaciaApi(u) {
      try { const x = new URL(u, location.href); const ruta = PREFIJO_API && x.pathname.startsWith(PREFIJO_API + '/') ? x.pathname.slice(PREFIJO_API.length) : x.pathname; return API_URL + ruta + x.search; } catch (e) { return u; }
    }
    let avisoVacaciones = '';   // se muestra en la cabecera si no se pudieron leer
    let JWT_TOKEN = '';   // se obtiene al iniciar sesión con el usuario de cada jefe (sin claves en el código)

    // Catálogo de Razones Sociales (se reemplaza en vivo con /Empresa/ de Django)
    let empresasCatalogo = [
      { id: 1, nombre: 'SURGICORP S.R.L.' },
      { id: 2, nombre: 'BIOPRO PERU S.R.L.' },
      { id: 3, nombre: 'MCKINSEY MEDICA S.R.L.' },
      { id: 4, nombre: 'RR MEDICAL S.R.L.' }
    ];

    // La razón social sale solo de Django (HU_EmpleadoBiometrico.empresa_id). Se borra el respaldo
    // por DNI que versiones anteriores guardaban en este navegador.
    try { localStorage.removeItem('huellero_razon_social_map'); } catch (e) {}

    const mesesCortos = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
    let semanasAnio52 = [];
    // Turno asignado por colaborador y fecha ("empId_YYYY-MM-DD" → "T2").
    // La fuente es Django (HU_AsignacionTurno); estos mapas son solo la copia en memoria.
    const mapaTurnosFecha = {};
    const mapaAsignacionId = {};              // "empId_YYYY-MM-DD" → id del registro en HU_AsignacionTurno
    const aniosAsignacionCargados = new Set();
    let empleadosDesdeDjango = false;         // true solo si los IDs de colaborador son los reales de Django
    // Turnos que antes se guardaban solo en este navegador: se suben una vez a Django y luego se borran de aquí
    let turnosLocalesPendientes = {};
    try { turnosLocalesPendientes = JSON.parse(localStorage.getItem('huellero_turnos_fecha') || '{}'); } catch (e) {}

    // REGLA DE SOBRETIEMPO: solo suma si se queda 60 min o más después de su hora oficial de salida.
    // Si se queda menos de 60 min, no suma nada. Si llega a 60 min o más, se cuentan todos los minutos extra.
    const MIN_SOBRETIEMPO = 60;
    const MIN_ANTICIPADO = 30;   // Ingreso anticipado: desde 30 min antes; suma solo si la jefatura lo aprueba en "6. Por Validar"
    const MIN_SALIDA_ANT = 30;   // Salida anticipada: desde 30 min antes de la hora (menos no pasa a validar ni descuenta); descuenta solo si la jefatura la marca "sin permiso"
    const MAX_ANTICIPO = 180;    // Se reconoce como ingreso / salida una marca hasta 3 h antes de la hora oficial
    const SALDO_DESDE = '2026-12-01'; // El saldo acumulado (horas a favor / que debe) corre desde esta fecha

    // Feriados nacionales del sector privado (D. Leg. 713 y modificatorias). No incluye días no laborables del sector público.
    // Actualizar cada año o si se publica una ley que traslade feriados.
    const FERIADOS = {
      '2026-01-01': 'Año Nuevo', '2026-04-02': 'Jueves Santo', '2026-04-03': 'Viernes Santo', '2026-05-01': 'Día del Trabajo',
      '2026-06-07': 'Batalla de Arica y Día de la Bandera', '2026-06-29': 'San Pedro y San Pablo', '2026-07-23': 'Día de la Fuerza Aérea',
      '2026-07-28': 'Fiestas Patrias', '2026-07-29': 'Fiestas Patrias', '2026-08-06': 'Batalla de Junín', '2026-08-30': 'Santa Rosa de Lima',
      '2026-10-08': 'Combate de Angamos', '2026-11-01': 'Todos los Santos', '2026-12-08': 'Inmaculada Concepción', '2026-12-09': 'Batalla de Ayacucho', '2026-12-25': 'Navidad',
      '2027-01-01': 'Año Nuevo', '2027-03-25': 'Jueves Santo', '2027-03-26': 'Viernes Santo', '2027-05-01': 'Día del Trabajo',
      '2027-06-07': 'Batalla de Arica y Día de la Bandera', '2027-06-29': 'San Pedro y San Pablo', '2027-07-23': 'Día de la Fuerza Aérea',
      '2027-07-28': 'Fiestas Patrias', '2027-07-29': 'Fiestas Patrias', '2027-08-06': 'Batalla de Junín', '2027-08-30': 'Santa Rosa de Lima',
      '2027-10-08': 'Combate de Angamos', '2027-11-01': 'Todos los Santos', '2027-12-08': 'Inmaculada Concepción', '2027-12-09': 'Batalla de Ayacucho', '2027-12-25': 'Navidad'
    };
    const feriadoDe = fechaIso => FERIADOS[fechaIso] || null;

    let areasCatalogo = [
      { id: 6, nombre: 'Logística Inversa' },
      { id: 32, nombre: 'Recursos Humanos' },
      { id: 15, nombre: 'Desarrollo Software' },
      { id: 3, nombre: 'Atenciones' }
    ];
    let puestosCatalogo = [
      { id: 12, nombre: 'Jefe' },
      { id: 21, nombre: 'Analista' },
      { id: 5, nombre: 'Asistente' },
      { id: 20, nombre: 'Recepción' },
      { id: 1, nombre: 'Programador' }
    ];
    let oficinasCatalogo = [
      { id: 1, nombre: 'Caminitos' },
      { id: 2, nombre: 'Batallón' }
    ];

    let horarios = [
      { id: 1, codigo: 'T1', nombre: 'Turno Ext. 01', hora_entrada: '07:00:00', hora_salida: '17:00:00', tiene_refrigerio: true, horas_refrigerio_texto: '1:00', horas_totales_texto: '9:00', minutos_tolerancia: 5 },
      { id: 2, codigo: 'T2', nombre: 'Turno Regular', hora_entrada: '08:00:00', hora_salida: '18:00:00', tiene_refrigerio: true, horas_refrigerio_texto: '1:00', horas_totales_texto: '9:00', minutos_tolerancia: 5 },
      { id: 3, codigo: 'T3', nombre: 'Turno Ext. 02', hora_entrada: '09:00:00', hora_salida: '19:00:00', tiene_refrigerio: true, horas_refrigerio_texto: '1:00', horas_totales_texto: '9:00', minutos_tolerancia: 5 },
      { id: 4, codigo: 'T4', nombre: 'Turno Ext. 03', hora_entrada: '15:00:00', hora_salida: '23:00:00', tiene_refrigerio: false, horas_refrigerio_texto: '', horas_totales_texto: '8:00', minutos_tolerancia: 5 },
      { id: 5, codigo: 'T5', nombre: 'Turno Sabatico regular', hora_entrada: '08:00:00', hora_salida: '12:00:00', tiene_refrigerio: false, horas_refrigerio_texto: '', horas_totales_texto: '4:00', minutos_tolerancia: 5 },
      { id: 6, codigo: 'T6', nombre: 'Turno Sabatico Ext. 01', hora_entrada: '10:00:00', hora_salida: '14:00:00', tiene_refrigerio: false, horas_refrigerio_texto: '', horas_totales_texto: '4:00', minutos_tolerancia: 5 }
    ];

    // Colaboradores: SIEMPRE desde Django (HU_EmpleadoBiometrico). No hay lista fija en el tablero.
    let empleados = [];

    let asistencias = [];

    let filtroEstadoActual = 'TODOS';
    let filtroRazonActual = 'TODAS';
    let filtroSedeActual = 'TODAS';

    function generar52Semanas(anio) {
      const lista = [];
      const anioObjetivo = Number(anio);
      const primeroEnero = new Date(anioObjetivo, 0, 1);
      const diaSem = primeroEnero.getDay();
      const offsetLunes = diaSem === 0 ? -6 : 1 - diaSem;
      const cursor = new Date(anioObjetivo, 0, 1 + offsetLunes);

      let sem = 1;
      while (sem <= 53 && cursor.getFullYear() <= anioObjetivo) {
        const dias = [];
        for (let d = 0; d < 7; d++) {
          const y = cursor.getFullYear();
          const m = cursor.getMonth();
          const diaNum = cursor.getDate();
          const iso = `${y}-${String(m + 1).padStart(2, '0')}-${String(diaNum).padStart(2, '0')}`;
          dias.push({
            fechaIso: iso,
            anio: y,
            diaMes: diaNum,
            mesIndex: m,
            nombreMesCorto: mesesCortos[m],
            esDomingo: d === 6,
            esSabado: d === 5
          });
          cursor.setDate(cursor.getDate() + 1);
        }
        lista.push({ numeroSemana: sem, dias });
        sem++;
      }
      semanasAnio52 = lista;
    }

    function horaAMin(h) {
      if (!h) return 0;
      const p = h.split(':').map(Number);
      return (p[0] || 0) * 60 + (p[1] || 0);
    }

    function obtenerRazonEmp(empId) {
      const e = empleados.find(x => x.id === empId);
      if (!e) return 'SURGICORP S.R.L.';
      // 1) empresa_id de Django  2) nombre_empresa de Django  3) Por defecto SURGICORP
      if (e.empresa_id) {
        const emp = empresasCatalogo.find(x => x.id === Number(e.empresa_id));
        if (emp) return emp.nombre;
      }
      if (e.nombre_empresa) return e.nombre_empresa;
      return 'SURGICORP S.R.L.';
    }

    function obtenerHorarioEmp(empId) {
      const e = empleados.find(x => x.id === empId);
      if (!e) return horarios[1];
      return horarios.find(h => h.id === e.horario) || horarios[1];
    }

    // ===================== CÁLCULO DE ASISTENCIA POR TURNO DEL DÍA =====================
    function infoDiaDesdeFecha(fechaIso) {
      const [y, m, d] = String(fechaIso).split('-').map(Number);
      const dow = new Date(y, m - 1, d).getDay();
      return { fechaIso, anio: y, mesIndex: m - 1, diaMes: d, esDomingo: dow === 0, esSabado: dow === 6 };
    }

    // El turno de la marcación sale del calendario de la pestaña 4 para ESA fecha (no del turno fijo del colaborador).
    // Devuelve null si ese día no tiene turno (descanso).
    function obtenerTurnoAsistencia(a) {
      if (!a.fecha) return obtenerHorarioEmp(a.empleado);
      const cod = obtenerTurnoFecha(a.empleado, infoDiaDesdeFecha(a.fecha));
      if (!cod) return null;
      return horarios.find(h => h.codigo === cod) || obtenerHorarioEmp(a.empleado);
    }

    // ===================== REGLA TEMPORAL: SOLO 2 MARCACIONES (ingreso y salida) =====================
    // Dentro del rango de fechas: el ingreso es la primera marca entre 3 h antes y 1 h después de la hora de entrada; la salida,
    // la última marca desde 1 h antes de la hora de salida (si no hay, la última desde 3 h antes = salida anticipada).
    // Las demás marcas quedan como observación.
    // El refrigerio se descuenta automático (1 h) solo a los turnos que lo tienen asignado. Aplica a todos.
    const REGLA_2_MARCAS = { desde: '2026-12-01', hasta: '2027-01-31', rangoMin: 60 };   // prorrogada a enero 2027; 4 marcas desde el 01/02/2027
    const enRegla2Marcas = f => Boolean(f) && f >= REGLA_2_MARCAS.desde && f <= REGLA_2_MARCAS.hasta;

    function clasificar2Marcas(o, hor) {
      const R = REGLA_2_MARCAS.rangoMin;
      const marcas = [];
      [o.hora_entrada, o.hora_inicio_refrigerio, o.hora_fin_refrigerio, o.hora_salida].filter(Boolean).sort()
        .forEach(m => { if (!marcas.length || horaAMin(m) - horaAMin(marcas[marcas.length - 1]) >= 2) marcas.push(m); }); // repetidas < 2 min
      const eO = horaAMin(hor.hora_entrada);
      let sO = horaAMin(hor.hora_salida);
      const nocturno = sO <= eO;
      if (nocturno) sO += 24 * 60;
      const minSal = m => (nocturno && horaAMin(m) < eO ? horaAMin(m) + 24 * 60 : horaAMin(m));
      const ent = marcas.find(m => horaAMin(m) - eO <= R && eO - horaAMin(m) <= MAX_ANTICIPO) || null;
      // Salida: desde 1 h antes de la hora de salida en adelante, sin límite (quedarse más = sobretiempo)
      let sals = marcas.filter(m => m !== ent && minSal(m) >= sO - R && (!ent || minSal(m) > horaAMin(ent)));
      if (!sals.length && ent) sals = marcas.filter(m => m !== ent && minSal(m) >= Math.max(sO - MAX_ANTICIPO, (eO + sO) / 2)); // se fue antes
      const sal = sals.length ? sals[sals.length - 1] : null;
      const fuera = marcas.filter(m => m !== ent && m !== sal);
      const hhmm = min => `${String(Math.floor(((min + 1440) % 1440) / 60)).padStart(2, '0')}:${String(((min % 60) + 60) % 60).padStart(2, '0')}`;
      const obs = fuera.length
        ? `📝 Marca fuera de rango: ${fuera.map(m => m.slice(0, 5)).join(', ')} (ingreso ${hhmm(eO - MAX_ANTICIPO)}–${hhmm(eO + R)}, salida desde ${hhmm(sO - MAX_ANTICIPO)})`
        : null;
      return { ent, sal, obs };
    }

    // Día libre trabajado con 2 marcaciones: la primera marca es el ingreso y la última la salida
    function clasificarDiaLibre(o) {
      const ent = o.hora_entrada || [o.hora_inicio_refrigerio, o.hora_fin_refrigerio, o.hora_salida].filter(Boolean)[0] || null;
      if (!ent) return { ent: null, sal: null };
      const min = m => (horaAMin(m) < horaAMin(ent) ? horaAMin(m) + 24 * 60 : horaAMin(m));
      const otras = [o.hora_inicio_refrigerio, o.hora_fin_refrigerio, o.hora_salida].filter(Boolean)
        .filter(m => min(m) - horaAMin(ent) >= 15).sort((x, y) => min(x) - min(y));   // menos de 15 min = marca repetida
      return { ent, sal: otras.length ? otras[otras.length - 1] : null };
    }

    // Minutos transcurridos desde las 00:00 de esa fecha (para saber si la jornada ya terminó)
    function minutosDesde(fechaIso) {
      const [y, m, d] = String(fechaIso).split('-').map(Number);
      return (Date.now() - new Date(y, m - 1, d).getTime()) / 60000;
    }

    // Recalcula tardanza, estado, horas trabajadas y sobretiempo (ya no se usan los valores guardados en Django)
    function recalcularAsistencia(a) {
      if (!a._orig) {
        a._orig = { hora_entrada: a.hora_entrada, hora_inicio_refrigerio: a.hora_inicio_refrigerio, hora_fin_refrigerio: a.hora_fin_refrigerio, hora_salida: a.hora_salida, estado: a.estado };
      }
      const o = a._orig;
      const hor = obtenerTurnoAsistencia(a);
      a._turno = hor;

      let ent = o.hora_entrada, ini = o.hora_inicio_refrigerio, fin = o.hora_fin_refrigerio, sal = o.hora_salida;
      // Turno sin refrigerio (T4, T5, T6): la 2.ª marcación es la Salida (Marcacion 04)
      if (hor && hor.tiene_refrigerio === false && ini && !fin && !sal) { sal = ini; ini = null; }
      a._modo2m = Boolean(hor) && enRegla2Marcas(a.fecha) && o.estado !== 'VACACIONES';
      a._obs2m = null;
      if (a._modo2m) {
        const c = clasificar2Marcas(o, hor);
        ent = c.ent; sal = c.sal; ini = null; fin = null; a._obs2m = c.obs;
      } else if (!hor && enRegla2Marcas(a.fecha)) {
        ({ ent, sal } = clasificarDiaLibre(o)); ini = null; fin = null;
      }
      a.hora_entrada = ent; a.hora_inicio_refrigerio = ini; a.hora_fin_refrigerio = fin; a.hora_salida = sal;

      a.minutos_tardanza = 0; a.horas_trabajadas = '0.00'; a.sobretiempo_min = 0; a.minutos_extra_salida = 0;
      a.anticipado_min = 0; a.extra_ingreso_min = 0; a.salida_ant_min = 0; a.salida_desc_min = 0; a.compensado_min = 0; a._faltaSalida = false;
      a._valSM = null; a._valST = null; a._valIA = null; a._valSA = null; a._valSS = null;
      const vac = esVacaciones(a.empleado, a.fecha);
      a._alertaVac = (vac && ent) ? '🏖️ Marcó estando de vacaciones aprobadas' : null;
      if (o.estado === 'VACACIONES' || (vac && !ent)) { a.estado = 'VACACIONES'; return a; }
      if (!ent) { if (!hor) { a.estado = 'DESCANSO'; return a; } return aplicarValidacionSinMarcacion(a); }   // RIT art. 19: lo decide la jefatura

      const mEnt = horaAMin(ent);
      const entOficial = hor ? horaAMin(hor.hora_entrada) : mEnt;
      const tolerancia = hor ? Number(hor.minutos_tolerancia ?? 5) : 0;
      // Tardanza: si supera la tolerancia, se cuenta desde la hora OFICIAL de ingreso
      a.minutos_tardanza = (hor && mEnt > entOficial + tolerancia) ? mEnt - entOficial : 0;
      a.estado = a.minutos_tardanza > 0 ? 'TARDANZA' : (hor ? 'PUNTUAL' : 'DÍA LIBRE TRABAJADO');
      // Ingreso anticipado: desde 30 min antes de la hora oficial. Suma solo lo aprobado por la jefatura.
      a.anticipado_min = (hor && entOficial - mEnt >= MIN_ANTICIPADO) ? entOficial - mEnt : 0;
      if (a.anticipado_min) {
        a._valIA = validacionDe(a.empleado, a.fecha, 'INGRESO_ANTICIPADO');
        a.extra_ingreso_min = minutosAprobados(a._valIA);
      }

      // Refrigerio: se descuenta lo real marcado, pero nunca menos de 1 h si el turno tiene refrigerio
      // (tomar 55 min no suma 5 min de trabajo). Si no lo marcó, se descuenta 1 h estándar.
      const refReal = (ini && fin) ? Math.max(0, horaAMin(fin) - horaAMin(ini)) : 0;
      const turnoConRef = hor && hor.tiene_refrigerio !== false;
      const refMin = turnoConRef && sal ? Math.max(60, refReal) : refReal;
      const inicioComputo = Math.max(mEnt, entOficial); // llegar antes no suma horas

      let trabajadoMin = 0;
      if (sal) {
        let mSal = horaAMin(sal);
        if (mSal < mEnt) mSal += 24 * 60; // salida pasada la medianoche
        if (hor) {
          let salOficial = horaAMin(hor.hora_salida);
          if (salOficial <= entOficial) salOficial += 24 * 60; // turno que termina a medianoche o después
          trabajadoMin = Math.max(0, Math.min(mSal, salOficial) - inicioComputo - refMin);
          a.minutos_extra_salida = Math.max(0, mSal - salOficial);
          // Salida anticipada: descuenta del saldo solo si la jefatura la marca "sin permiso"
          if (salOficial - mSal >= MIN_SALIDA_ANT && minutosDesde(a.fecha) >= salOficial) {
            a.salida_ant_min = salOficial - mSal;
            a._valSA = validacionDe(a.empleado, a.fecha, 'SALIDA_ANTICIPADA');
            if (a._valSA && a._valSA.decision === 'RECHAZADO') a.salida_desc_min = a.salida_ant_min;
            if (a._valSA && a._valSA.decision === 'APROBADO') a.compensado_min = a.salida_ant_min;   // salió antes a cuenta de su saldo
            if (a._valSA && a._valSA.decision === 'TRABAJO_ACREDITADO') trabajadoMin = Number(a._valSA.minutos_aprobados) || 0; // olvidó marcar la salida
          }
        } else {
          trabajadoMin = Math.max(0, mSal - mEnt - refMin);
          a.minutos_extra_salida = trabajadoMin; // día sin turno: todo lo trabajado es extra
        }
        // Se registra toda la permanencia posterior; el sobretiempo pagable es solo lo aprobado en "6. Por Validar" (RIT art. 23)
        const vs = validacionDe(a.empleado, a.fecha, 'SOBRETIEMPO');
        a._valST = vs;
        a.sobretiempo_min = minutosAprobados(vs);
      } else {
        if (ini) trabajadoMin = Math.max(0, horaAMin(ini) - inicioComputo); // jornada en curso (en refrigerio)
        // Jornada terminada (día siguiente, o 2 h después de un turno que cruza la medianoche) sin marca de salida
        let finTurno = hor ? horaAMin(hor.hora_salida) : 0;
        if (hor && finTurno <= entOficial) finTurno += 24 * 60;
        if (minutosDesde(a.fecha) >= Math.max(24 * 60, finTurno + 120)) {
          a._faltaSalida = true;
          a._valSS = validacionDe(a.empleado, a.fecha, 'SIN_SALIDA');
          if (a._valSS && a._valSS.decision === 'TRABAJO_ACREDITADO') trabajadoMin = Number(a._valSS.minutos_aprobados) || 0;
        }
      }
      a.horas_trabajadas = (trabajadoMin / 60).toFixed(2);
      return a;
    }

    function recalcularTodasAsistencias() {
      asistencias.forEach(recalcularAsistencia);
    }

    const minutosAprobados = v => v && ['APROBADO', 'PARCIAL'].includes(v.decision) ? (Number(v.minutos_aprobados) || 0) : 0;

    // SALDO = (ingreso anticipado + sobretiempo aprobados) − (tardanza + salida anticipada sin permiso + compensado). Positivo = a favor del colaborador.
    // El saldo no se paga: solo se compensa con salidas anticipadas o días de descanso (decisión "Compensa saldo" en 6. Por Validar).
    const saldoDia = a => !a.fecha || a.fecha < SALDO_DESDE ? 0
      : (a.sobretiempo_min || 0) + (a.extra_ingreso_min || 0) - (a.minutos_tardanza || 0) - (a.salida_desc_min || 0) - (a.compensado_min || 0);
    // Días completos de descanso a cuenta del saldo (no tienen marcación, se leen de las validaciones)
    const diasCompensados = empId => Object.values(mapaValidaciones).filter(v => v.empleado === empId && v.tipo === 'SIN_MARCACION' && v.decision === 'APROBADO'
      && v.fecha >= SALDO_DESDE && !asistencias.some(a => a.empleado === empId && a.fecha === v.fecha && a.hora_entrada));
    const sumaMin = vs => vs.reduce((s, v) => s + (Number(v.minutos_aprobados) || 0), 0);
    const saldoAcumulado = (empId, hasta) => asistencias.reduce((s, a) => s + (a.empleado === empId && a.fecha <= hasta ? saldoDia(a) : 0), 0)
      - sumaMin(diasCompensados(empId).filter(v => v.fecha <= hasta));
    const fmtSaldo = m => !m ? '0:00' : m > 0 ? `${fmtHM(m)} a favor` : `${fmtHM(-m)} debe`;

    // Texto de una celda que depende de la jefatura: lo aprobado, "⏳ h:mm" si falta validar, 0:00 si no hay nada o se rechazó
    const celdaValidable = (detectado, val, contado) => detectado > 0 && (!val || val.decision === 'PENDIENTE') ? `⏳ ${fmtHM(detectado)}` : fmtHM(contado);

    // Todas las alertas de la jornada (tablero, reportes 01 y 06)
    function alertasJornada(a) {
      const l = [];
      const fer = a.hora_entrada ? feriadoDe(a.fecha) : null;
      if (fer) l.push(`🎉 Trabajó en feriado: ${fer}`);
      if (a._faltaSalida) l.push(a._valSS && a._valSS.decision !== 'PENDIENTE' ? `Sin marca de salida (${etiqDecision('SIN_SALIDA', a._valSS.decision).toLowerCase()})` : '⚠️ Falta marca de salida');
      if (a.salida_ant_min) l.push(`🚪 Salió ${a.salida_ant_min} min antes${a._valSA && a._valSA.decision !== 'PENDIENTE' ? ` (${etiqDecision('SALIDA_ANTICIPADA', a._valSA.decision).toLowerCase()})` : ''}`);
      const ref = evaluarAlertaRefrigerio(a);
      if (ref) l.push(ref);
      return l.length ? l.join(' · ') : null;
    }

    // Minutos entre ingreso y salida del turno; si la salida es <= ingreso, termina al día siguiente
    function minutosJornada(ent, sal) {
      let d = horaAMin(sal) - horaAMin(ent);
      if (d <= 0) d += 24 * 60;
      return d;
    }

    function fmtHM(min) {
      const m = Math.round(Number(min) || 0);
      return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
    }

    function evaluarAlertaRefrigerio(a) {
      if (a._alertaVac) return a._alertaVac;
      const hor = a._turno !== undefined ? a._turno : obtenerTurnoAsistencia(a);
      if (!hor) return null;
      if (a._modo2m) return a._obs2m; // regla temporal de 2 marcaciones: no hay refrigerio marcado
      if (hor.tiene_refrigerio === false) {
        if (a.hora_inicio_refrigerio || a.hora_fin_refrigerio) {
          return `🚨 REPORTAR: Turno ${hor.codigo} sin refrigerio marcó en umbral de refrigerio`;
        }
        if (a.hora_salida && hor.hora_salida) {
          const salMarcada = horaAMin(a.hora_salida);
          const salOficial = horaAMin(hor.hora_salida);
          // Solo reportar si la 2.ª marcación (Salida) ocurre dentro del umbral de refrigerio (12:00 PM a 04:00 PM) antes de su hora de salida
          const enUmbralRefrig = salMarcada >= 12 * 60 && salMarcada <= 16 * 60 && salMarcada < salOficial;
          if (enUmbralRefrig) {
            return `🚨 REPORTAR: Turno ${hor.codigo} sin refrigerio marcó 2.ª vez en umbral de refrigerio (${a.hora_salida.slice(0, 5)} → Salida)`;
          }
        }
        return null;
      }
      if (!a.hora_inicio_refrigerio && !a.hora_fin_refrigerio) return null;
      // Turnos que inician desde las 12:00 (tarde/noche): el refrigerio no está sujeto a la franja 12:00-16:00, solo a la duración
      if (horaAMin(hor.hora_entrada) >= 12 * 60) {
        if (!a.hora_inicio_refrigerio || !a.hora_fin_refrigerio) return null;
        let durT = horaAMin(a.hora_fin_refrigerio) - horaAMin(a.hora_inicio_refrigerio);
        if (durT < 0) durT += 24 * 60;
        return durT > 60 ? `⚠️ Exceso +${durT - 60}m (> 60m)` : null;
      }
      const iniMin = horaAMin(a.hora_inicio_refrigerio);
      const alertaIng = iniMin < 12 * 60 ? `⚠️ Salida ${a.hora_inicio_refrigerio.slice(0, 5)} antes de 12:00 (¿refrigerio?)`
        : iniMin > 15 * 60 ? '⚠️ Ingreso Refrig. > 03:00 PM' : null;
      if (!a.hora_fin_refrigerio) return alertaIng;
      const finMin = horaAMin(a.hora_fin_refrigerio);
      const dur = Math.max(0, finMin - iniMin);
      if (dur > 60) return `⚠️ Exceso +${dur - 60}m (> 60m)`;
      if (finMin > 16 * 60) return '⚠️ Salida Refrig. > 04:00 PM';
      return alertaIng;
    }

    function claseBadgeRazon(rs) {
      if (rs === 'MCKINSEY MEDICA S.R.L.') return 'bg-teal-50 text-teal-800 border-teal-300';
      if (rs === 'RR MEDICAL S.R.L.') return 'bg-purple-50 text-purple-800 border-purple-300';
      if (rs === 'BIOPRO PERU S.R.L.') return 'bg-amber-50 text-amber-800 border-amber-300';
      return 'bg-indigo-50 text-indigo-800 border-indigo-300';
    }

    function cambiarFiltroRazonSocial(val) {
      filtroRazonActual = val;
      renderizarTodo();
    }

    function cambiarFiltroSede(val) {
      filtroSedeActual = val;
      renderizarTodo();
    }

    function headersAuth() {
      return {
        'Authorization': `Bearer ${JWT_TOKEN}`,
        'Content-Type': 'application/json',
        'Accept': 'application/json'
      };
    }

    // Un segundo clic en "Actualizar datos" espera la carga que ya está en marcha, salvo que se haya iniciado otra sesión
    let sincronizacionEnCurso = null;
    function sincronizarDesdeApiJairo() {
      if (sincronizacionEnCurso && sincronizacionEnCurso.token === JWT_TOKEN) return sincronizacionEnCurso.promesa;
      const esta = { token: JWT_TOKEN };
      sincronizacionEnCurso = esta;
      esta.promesa = cargarDatos().finally(() => { if (sincronizacionEnCurso === esta) sincronizacionEnCurso = null; });
      return esta.promesa;
    }

    async function cargarDatos() {
      const anio = Number(document.getElementById('cal-anio').value || 2026);
      generar52Semanas(anio);
      if (!JWT_TOKEN) { mostrarLogin(); return; }
      if (sesion && sesion.soloRemoto) return;   // solo marca a distancia: no carga datos de nadie
      aplicarHorarios(leerDeCache('HU_HorarioTurno') || []);   // mientras llegan los de Django
      renderizarTodo();
      estadoConexion('cargando');
      try {
        // Todo se pide a la vez, pero se aplica en orden: catálogos → horarios → colaboradores → movimientos
        const pedir = p => { p.catch(() => {}); return p; };   // el error se trata al aplicar cada lista
        const pedidos = {
          empleados: pedir(leerTodoDjango('HU_EmpleadoBiometrico')),
          asistencias: pedir(leerTodoDjango('HU_RegistroAsistencia')),
          vacaciones: pedir(leerVacacionesAprobadas()),
          validaciones: pedir(leerTodoDjango('HU_ValidacionJornada')),
          emergencias: pedir(leerTodoDjango('HU_CronogramaEmergencia')),
          asignaciones: pedir(leerTodoDjango('HU_AsignacionTurno', `&fecha_year=${anio}`))
        };
        await Promise.all([cargarEmpresasDesdeDjango(), cargarOficinasDesdeDjango(), cargarCatalogosEU(), cargarSubAreasDesdeDjango(), cargarHorariosDesdeDjango()]);
        await cargarEmpleadosDesdeDjango(pedidos.empleados);
        aniosAsignacionCargados.clear();
        await Promise.all([
          cargarAsistenciasDesdeDjango(pedidos.asistencias), cargarVacacionesDesdeDjango(pedidos.vacaciones),
          cargarValidacionesDesdeDjango(pedidos.validaciones), cargarEmergenciasDesdeDjango(pedidos.emergencias),
          cargarAsignacionesDesdeDjango(anio, pedidos.asignaciones)
        ]);
        estadoConexion(empleadosDesdeDjango ? 'ok' : 'error');
      } catch (err) {
        estadoConexion('error');
      }
      poblarSelectoresEmpresaYSede();
      renderizarTodo();
      // Migraciones de una sola vez (solo con IDs reales de Django para no cruzar colaboradores)
      if (empleadosDesdeDjango && Object.keys(turnosLocalesPendientes).length) {
        await subirTurnosLocalesPendientes();
        renderizarTodo();
      }
    }

    // ===================== CATÁLOGOS GUARDADOS EN EL NAVEGADOR (7 días, ver cache-catalogos.js) =====================
    const CATALOGOS = ['Empresa', 'EU_Oficina', 'EU_Area', 'EU_Puesto', 'HU_SubArea'];

    async function leerCatalogo(endpoint, forzar = false) {
      const guardado = forzar ? null : leerDeCache(endpoint);
      if (guardado) return guardado;
      const lista = await leerTodoDjango(endpoint);
      guardarEnCache(endpoint, lista);
      return lista;
    }

    // Botón "Actualizar catálogos": vuelve a leerlos de Django sin esperar los 7 días. Si uno falla queda el que había.
    async function actualizarCatalogos() {
      const boton = document.getElementById('btn-catalogos');
      if (!JWT_TOKEN) { mostrarLogin(); return; }
      if (boton.disabled) return;
      const texto = boton.textContent;
      boton.disabled = true;
      boton.textContent = '⏳ Actualizando…';
      const nombres = [...CATALOGOS, 'HU_HorarioTurno', 'tipos de validación'];
      const pedidos = await Promise.allSettled([
        ...CATALOGOS.map(e => leerCatalogo(e, true)), leerCatalogo('HU_HorarioTurno', true), leerTiposValidacion(true)
      ]);
      await Promise.all([cargarEmpresasDesdeDjango(), cargarOficinasDesdeDjango(), cargarCatalogosEU(), cargarSubAreasDesdeDjango()]);
      const turnos = pedidos[CATALOGOS.length];
      if (turnos.status === 'fulfilled') aplicarHorarios(turnos.value);
      poblarSelectoresEmpresaYSede();
      renderizarTodo();
      // 403: ese usuario nunca pudo leer ese catálogo, no es una falla
      const fallidos = nombres.filter((n, i) => pedidos[i].status === 'rejected' && !/HTTP 403/.test(String(pedidos[i].reason && pedidos[i].reason.message)));
      boton.textContent = fallidos.length ? '⚠️ Catálogos incompletos' : '✅ Catálogos al día';
      if (fallidos.length) console.warn('⚠️ Catálogos que no se pudieron actualizar:', fallidos.join(', '));
      setTimeout(() => { boton.textContent = texto; boton.disabled = false; }, 2500);
    }

    // Indicador de conexión en la cabecera: estado real y hora de la última actualización
    function estadoConexion(estado) {
      const b = document.getElementById('estado-api-badge');
      if (!b) return;
      const estilos = {
        cargando: ['bg-slate-500/20 text-slate-300 border-slate-500/40', '● Actualizando…'],
        ok: ['bg-emerald-500/20 text-emerald-300 border-emerald-500/40',
             `● Conectado · ${empleados.length} colab. · actualizado ${new Date().toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' })}${avisoVacaciones}`],
        error: ['bg-rose-500/20 text-rose-300 border-rose-500/40', sinPermisoHuellero
          ? '● Tu usuario no tiene el permiso "Huellero" en Django · pídelo a RRHH / Sistemas'
          : '● Sin conexión con Django · revisa la red y presiona Actualizar']
      };
      const [cls, txt] = estilos[estado] || estilos.error;
      b.className = `px-2.5 py-0.5 rounded-full border text-xs font-bold ${cls}`;
      b.textContent = txt;
    }

    // Lee todas las páginas de un endpoint DRF (sigue el enlace "next")
    let sinPermisoHuellero = false; // 403 al leer colaboradores: al usuario le falta el grupo "Huellero" en Django
    const FILAS_POR_PAGINA = 1000;  // máximo que acepta Django; sin "top" manda de 60 en 60
    async function leerTodoDjango(endpoint, params = '') {
      let url = `${API_URL}/${endpoint}/?format=json&top=${FILAS_POR_PAGINA}${params}`;
      const todo = [];
      while (url) {
        const res = await fetch(url, { headers: headersAuth() });
        if (res.status === 401) { mostrarLogin('Tu sesión expiró. Vuelve a ingresar.'); throw new Error('sesión expirada'); }
        if (!res.ok) throw new Error(`${endpoint}: HTTP ${res.status}`);
        const data = await res.json();
        if (Array.isArray(data)) { todo.push(...data); break; }
        todo.push(...(data.results || []));
        url = data.next ? urlHaciaApi(data.next) : null;
      }
      return todo;
    }

    function mostrarEstadoTurnos(texto, tipo = 'info') {
      const el = document.getElementById('estado-sync-turnos');
      if (!el) return;
      el.textContent = texto;
      el.className = 'text-[11px] font-bold mt-1 ' +
        (tipo === 'ok' ? 'text-emerald-700' : tipo === 'error' ? 'text-rose-700' : 'text-slate-500');
    }

    // Turnos por día desde HU_AsignacionTurno (un año a la vez, con el filtro fecha_year de Jairo)
    async function cargarAsignacionesDesdeDjango(anio, pedido) {
      try {
        const lista = await (pedido || leerTodoDjango('HU_AsignacionTurno', `&fecha_year=${anio}`));
        Object.keys(mapaTurnosFecha).forEach(k => {
          if (k.split('_')[1].startsWith(`${anio}-`)) { delete mapaTurnosFecha[k]; delete mapaAsignacionId[k]; }
        });
        lista.forEach(a => {
          const hor = horarios.find(h => h.id === Number(a.turno));
          if (!hor) return;
          const k = `${a.empleado}_${a.fecha}`;
          mapaTurnosFecha[k] = hor.codigo;
          mapaAsignacionId[k] = a.id;
        });
        aniosAsignacionCargados.add(anio);
        return true;
      } catch (e) {
        console.warn('⚠️ HU_AsignacionTurno no disponible.', e);
        mostrarEstadoTurnos('⚠️ No se pudieron leer los turnos asignados desde Django.', 'error');
        return false;
      }
    }

    // Crea, actualiza o borra la asignación de un día en Django. cod = '' → se borra (vuelve al turno base).
    async function guardarAsignacionDjango(empId, fechaIso, cod) {
      const k = `${empId}_${fechaIso}`;
      const id = mapaAsignacionId[k];
      const hor = cod ? horarios.find(h => h.codigo === cod) : null;
      if (cod && !hor) throw new Error(`el turno ${cod} no existe`);

      if (!hor) {
        if (id) {
          const res = await fetch(`${API_URL}/HU_AsignacionTurno/${id}/`, { method: 'DELETE', headers: headersAuth() });
          if (!res.ok && res.status !== 404) throw new Error(`HTTP ${res.status}`);
        }
        delete mapaAsignacionId[k];
        return;
      }

      const url = id ? `${API_URL}/HU_AsignacionTurno/${id}/?format=json` : `${API_URL}/HU_AsignacionTurno/?format=json`;
      const body = id ? { turno: hor.id } : { empleado: Number(empId), fecha: fechaIso, turno: hor.id };
      const res = await fetch(url, { method: id ? 'PATCH' : 'POST', headers: headersAuth(), body: JSON.stringify(body) });
      if (!res.ok) throw new Error(`HTTP ${res.status} ${(await res.text()).slice(0, 150)}`);
      const data = await res.json();
      mapaAsignacionId[k] = data.id;
    }

    // Una sola vez: los turnos que estaban solo en este navegador se suben a HU_AsignacionTurno
    async function subirTurnosLocalesPendientes() {
      const claves = Object.keys(turnosLocalesPendientes);
      if (!claves.length) return;
      let subidos = 0;
      for (const k of claves) {
        const cod = turnosLocalesPendientes[k];
        const [empId, fechaIso] = k.split('_');
        const valido = cod && fechaIso && empleados.some(e => e.id === Number(empId)) && horarios.some(h => h.codigo === cod);
        if (valido && !(k in mapaTurnosFecha)) {
          try {
            await guardarAsignacionDjango(empId, fechaIso, cod);
            mapaTurnosFecha[k] = cod;
            subidos++;
          } catch (e) {
            console.warn(`⚠️ No se pudo subir el turno ${k}`, e);
            continue; // queda pendiente para el próximo ingreso
          }
        }
        delete turnosLocalesPendientes[k];
      }
      try {
        if (Object.keys(turnosLocalesPendientes).length) localStorage.setItem('huellero_turnos_fecha', JSON.stringify(turnosLocalesPendientes));
        else localStorage.removeItem('huellero_turnos_fecha');
      } catch (e) {}
      if (subidos) mostrarEstadoTurnos(`✅ ${subidos} turnos que estaban solo en este navegador se subieron a Django.`, 'ok');
    }

    // Normaliza respuesta DRF paginada ({results: [...]}) o lista simple
    async function leerListaDjango(endpoint) {
      const res = await fetch(`${API_URL}/${endpoint}/?format=json`, { headers: headersAuth() });
      if (!res.ok) throw new Error(`${endpoint}: HTTP ${res.status}`);
      const data = await res.json();
      return Array.isArray(data) ? data : (data.results || []);
    }

    // Razones Sociales en vivo desde /Empresa/ (SURGICORP, BIOPRO, MCKINSEY, RR MEDICAL)
    async function cargarEmpresasDesdeDjango() {
      try {
        const lista = await leerCatalogo('Empresa');
        if (lista.length) empresasCatalogo = lista.map(x => ({ id: x.id, nombre: String(x.empresa || '').trim() })).filter(x => x.nombre);
      } catch (e) { console.warn('⚠️ Empresa no disponible, se usa catálogo local.', e); }
    }

    // Sedes en vivo desde /EU_Oficina/ (Caminitos, Batallón)
    async function cargarOficinasDesdeDjango() {
      try {
        const lista = await leerCatalogo('EU_Oficina');
        if (lista.length) oficinasCatalogo = lista.map(x => ({ id: x.id, nombre: x.nombre })).sort((a, b) => a.id - b.id);
      } catch (e) { console.warn('⚠️ EU_Oficina no disponible, se usa catálogo local.', e); }
    }

    // Colaboradores en vivo desde HU_EmpleadoBiometrico
    async function cargarEmpleadosDesdeDjango(pedido) {
      try {
        const lista = await (pedido || leerTodoDjango('HU_EmpleadoBiometrico'));
        empleados = lista.filter(e => e.activo !== false).map(e => ({
          id: e.id,
          dni: String(e.dni || '').trim(),
          nombres: e.nombres || '',
          apellidos: e.apellidos || '',
          id_area: e.id_area,
          nombre_area: e.nombre_area || '',
          id_puesto: e.id_puesto,
          nombre_puesto: e.nombre_puesto || '',
          id_oficina: e.id_oficina,
          nombre_oficina: e.nombre_oficina || (oficinasCatalogo.find(o => o.id === e.id_oficina) || {}).nombre || 'Caminitos',
          empresa_id: e.empresa_id ?? null,
          nombre_empresa: e.nombre_empresa || '',
          horario: e.horario,
          nombre_horario: e.nombre_horario || '',
          tiene_huella_registrada: e.tiene_huella_registrada,
          activo: e.activo,
          sub_area: idDe(e.sub_area),
          usuario_id: idDe(e.usuario_id ?? e.usuario),   // usuario de Django vinculado (pestaña 11: marcaciones remotas de su equipo)
          // Área = solo la sub-área propia del Huellero (HU_SubArea); ya no se usa el campo "area" de Usuarios Extendidos
          area_texto: e.nombre_sub_area || nombreSubArea(idDe(e.sub_area)) || ''
        })).sort((a, b) => a.apellidos.localeCompare(b.apellidos));
        // Un jefe solo ve a los colaboradores de su jefatura (EU Área)
        if (sesion && !sesion.esAdmin) empleados = empleados.filter(puedeVerEmpleado);
        empleadosDesdeDjango = true;
        sinPermisoHuellero = false;
      } catch (e) {
        sinPermisoHuellero = /HTTP 403/.test(String(e && e.message));
        console.warn('⚠️ HU_EmpleadoBiometrico no disponible, se mantienen datos locales.', e);
      }
    }

    // Marcaciones en vivo desde HU_RegistroAsistencia
    async function cargarAsistenciasDesdeDjango(pedido) {
      try {
        const idsVisibles = new Set(empleados.map(e => e.id));
        const lista = (await (pedido || leerTodoDjango('HU_RegistroAsistencia')))
          .filter(a => (sesion && sesion.esAdmin) || idsVisibles.has(Number(a.empleado)));
        // Lo que se ve es exactamente lo que hay en Django (ya no se borra nada automáticamente al abrir la página)
        asistencias = lista
          .map(a => ({
            ...a,
            minutos_tardanza: Number(a.minutos_tardanza) || 0,
            exceso_refrigerio_min: Number(a.exceso_refrigerio_min) || 0,
            horas_trabajadas: a.horas_trabajadas || '0.00'
          }));
      } catch (e) { console.warn('⚠️ HU_RegistroAsistencia no disponible, se mantienen datos locales.', e); }
    }

    // ===================== ELIMINAR MARCACIONES PARA PRUEBAS (LOCAL Y DJANGO SQL SERVER) =====================
    let idsAsistenciasEliminadasLocal = new Set();
    try { localStorage.removeItem('huellero_asist_borradas'); } catch (e) {}   // la lista vieja borraba ids 1-8 en Django al abrir

    function guardarIdsEliminados() {
      try { localStorage.setItem('huellero_asist_borradas', JSON.stringify([...idsAsistenciasEliminadasLocal])); } catch (e) {}
    }

    async function eliminarMarcacionIndividual(idAsistencia) {
      const reg = asistencias.find(a => Number(a.id) === Number(idAsistencia));
      if (!reg) return;
      if (!confirm(`¿Eliminar la marcación de ${reg.nombre_completo || reg.dni} (${reg.fecha || 'Hoy'})?`)) return;

      idsAsistenciasEliminadasLocal.add(Number(idAsistencia));
      guardarIdsEliminados();
      asistencias = asistencias.filter(a => Number(a.id) !== Number(idAsistencia));
      renderizarTodo();

      try {
        await fetch(`${API_URL}/HU_RegistroAsistencia/${idAsistencia}/`, {
          method: 'DELETE',
          headers: headersAuth()
        });
      } catch (e) {}
    }



    // Reconstruye los desplegables de Razón Social y Sede (filtro global + formulario de colaborador)
    function poblarSelectoresEmpresaYSede() {
      const selRazon = document.getElementById('filtro-razon-global');
      selRazon.innerHTML = `<option value="TODAS">🏢 Todas las Empresas (${empresasCatalogo.length})</option>` +
        empresasCatalogo.map(x => `<option value="${x.nombre}">${x.nombre}</option>`).join('');
      if (filtroRazonActual !== 'TODAS' && !empresasCatalogo.some(x => x.nombre === filtroRazonActual)) filtroRazonActual = 'TODAS';
      selRazon.value = filtroRazonActual;

      const formRazon = document.getElementById('emp-razon');
      const valRazon = formRazon.value;
      formRazon.innerHTML = empresasCatalogo.map(x => `<option value="${x.nombre}">${x.nombre}</option>`).join('');
      if (valRazon) formRazon.value = valRazon;

      const selSede = document.getElementById('filtro-sede-global');
      selSede.innerHTML = `<option value="TODAS">📍 Todas las Sedes (${oficinasCatalogo.length})</option>` +
        oficinasCatalogo.map(o => `<option value="${o.nombre}">${o.nombre}</option>`).join('');
      if (filtroSedeActual !== 'TODAS' && !oficinasCatalogo.some(o => o.nombre === filtroSedeActual)) filtroSedeActual = 'TODAS';
      selSede.value = filtroSedeActual;

      const formSede = document.getElementById('emp-oficina');
      const valSede = formSede.value;
      formSede.innerHTML = oficinasCatalogo.map(o => `<option value="${o.id}">${o.nombre}</option>`).join('');
      if (valSede) formSede.value = valSede;
    }

    // Lee los turnos guardados en Django (HU_HorarioTurno) para que no se pierdan al presionar F5.
    // Siempre se piden: con una hora vieja se calcularían mal las tardanzas. La copia guardada solo cubre la espera o un fallo.
    async function cargarHorariosDesdeDjango() {
      try { aplicarHorarios(await leerCatalogo('HU_HorarioTurno', true)); }
      catch (e) { console.warn('⚠️ HU_HorarioTurno no disponible, se usan los turnos que ya estaban.', e); }
    }

    let horariosAplicados = '';   // no vuelve a dibujar todo si Django devuelve los mismos turnos
    function aplicarHorarios(listaDjango) {
      try {
        const lista = listaDjango.filter(h => h.activo !== false);
        const huella = JSON.stringify(lista);
        if (!lista.length || huella === horariosAplicados) return;

        const mapeados = lista.map(h => {
          // El nombre en Django tiene el formato: "T7 - Turno Ext. 01 (-01Hrs) (08:00-16:00 | Refrig. 1:00h)"
          const coincidencia = String(h.nombre || '').match(/^(T\d+)\s*-\s*(.+?)\s*\(\d{2}:\d{2}-\d{2}:\d{2}.*\)\s*$/);
          const codigo = coincidencia ? coincidencia[1] : null;
          const nombreLimpio = coincidencia ? coincidencia[2] : h.nombre;
          const tieneRef = !(h.hora_inicio_refrigerio === '00:00:00' && h.hora_fin_refrigerio === '00:00:00');
          // Horas netas calculadas con las horas del turno (soporta turnos que cruzan medianoche)
          const netoMin = Math.max(0, minutosJornada(h.hora_entrada, h.hora_salida) - (tieneRef ? 60 : 0));
          return {
            id: h.id,
            codigo,
            nombre: nombreLimpio,
            hora_entrada: h.hora_entrada,
            hora_salida: h.hora_salida,
            tiene_refrigerio: tieneRef,
            hora_inicio_refrigerio: h.hora_inicio_refrigerio,
            hora_fin_refrigerio: h.hora_fin_refrigerio,
            horas_refrigerio_texto: tieneRef ? '1:00' : '',
            horas_totales_texto: fmtHM(netoMin),
            minutos_tolerancia: Number(h.minutos_tolerancia ?? 5)
          };
        }).filter(h => h.codigo); // Solo turnos con código T1, T2, ... T7

        if (!mapeados.length) return;
        mapeados.sort((a, b) => Number(a.codigo.slice(1)) - Number(b.codigo.slice(1)));

        // Conserva la relación colaborador → código de turno usando el código (T1..Tn)
        const codigoPorEmpleado = {};
        empleados.forEach(e => { codigoPorEmpleado[e.id] = (horarios.find(x => x.id === e.horario) || {}).codigo; });
        horarios = mapeados;
        empleados.forEach(e => {
          const nuevo = horarios.find(x => x.codigo === codigoPorEmpleado[e.id]);
          if (nuevo) e.horario = nuevo.id;
        });

        horariosAplicados = huella;
        actualizarSelectoresMasivos();
        renderizarTodo();
      } catch (e) { console.warn('⚠️ No se pudieron aplicar los turnos.', e); }
    }

    // Reconstruye los desplegables del asignador masivo con todos los turnos (incluye T7, T8...)
    function actualizarSelectoresMasivos() {
      const opc = (sel) => horarios.map(h => `<option value="${h.codigo}" ${h.codigo === sel ? 'selected' : ''}>${h.codigo} (${h.hora_entrada.slice(0,5)} - ${h.hora_salida.slice(0,5)})</option>`).join('');
      const lv = document.getElementById('masivo-lunvie');
      const sa = document.getElementById('masivo-sabado');
      const dom = document.getElementById('masivo-domingo');
      if (lv) lv.innerHTML = `<option value="">-- Vacío --</option>` + opc(lv.value || 'T2');
      if (sa) sa.innerHTML = `<option value="">-- Vacío --</option>` + opc(sa.value || 'T5');
      if (dom) dom.innerHTML = `<option value="">-- Vacío (Por defecto) --</option>` + opc(dom.value || '');
    }

    // ===================== TABLERO DIARIO =====================
    // Fecha local (Lima), no UTC: después de las 19:00 toISOString() ya daría el día siguiente
    function hoyIsoLocal() {
      const d = new Date();
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    }
    function fechaTablero() {
      const inp = document.getElementById('filtro-fecha-tablero');
      if (inp && !inp.value) inp.value = hoyIsoLocal();
      return (inp && inp.value) || hoyIsoLocal();
    }

    // Registros del día elegido (filtros Razón Social / Sede) + FALTAS: colaboradores con turno ese día
    // que no marcaron. Hoy solo cuenta como falta si ya pasó su hora de ingreso + tolerancia.
    // Las faltas son filas calculadas (no se guardan en Django).
    function registrosDelDiaTablero() {
      const fecha = fechaTablero();
      const hoy = hoyIsoLocal();
      const pasaFiltros = empId => {
        const emp = empleados.find(e => e.id === empId) || {};
        if (filtroRazonActual !== 'TODAS' && obtenerRazonEmp(empId) !== filtroRazonActual) return false;
        if (filtroSedeActual !== 'TODAS' && (emp.nombre_oficina || 'Caminitos') !== filtroSedeActual) return false;
        return true;
      };
      const delDia = asistencias.filter(a => a.fecha === fecha && pasaFiltros(a.empleado));
      if (fecha > hoy) return delDia;
      const conRegistro = new Set(delDia.map(a => a.empleado));
      const ahora = new Date();
      const minAhora = ahora.getHours() * 60 + ahora.getMinutes();
      const dia = infoDiaDesdeFecha(fecha);
      const faltas = [];
      empleados.forEach(emp => {
        if (conRegistro.has(emp.id) || !pasaFiltros(emp.id)) return;
        const cod = obtenerTurnoFecha(emp.id, dia);
        const hor = cod ? horarios.find(h => h.codigo === cod) : null;
        // Sin turno ese día: VACACIONES (aprobadas en la app de Vacaciones) o DESCANSO
        // Hoy y aún no llega su hora de ingreso (+ tolerancia): POR INGRESAR, no falta
        const porIngresar = hor && fecha === hoy && minAhora <= horaAMin(hor.hora_entrada) + Number(hor.minutos_tolerancia ?? 5);
        const estado = !hor ? (esVacaciones(emp.id, fecha) ? 'VACACIONES' : 'DESCANSO') : porIngresar ? (feriadoDe(fecha) ? 'FERIADO' : 'POR INGRESAR') : 'FALTA';
        const filaVirtual = {
          id: null, virtual: true, empleado: emp.id, dni: emp.dni, nombre_completo: `${emp.apellidos}, ${emp.nombres}`, fecha,
          hora_entrada: null, hora_inicio_refrigerio: null, hora_fin_refrigerio: null, hora_salida: null,
          estado, _turno: hor, minutos_tardanza: 0, horas_trabajadas: '0.00', sobretiempo_min: 0,
          minutos_extra_salida: 0, anticipado_min: 0, extra_ingreso_min: 0, salida_ant_min: 0, salida_desc_min: 0
        };
        if (estado === 'FALTA') aplicarValidacionSinMarcacion(filaVirtual);
        faltas.push(filaVirtual);
      });
      // Al final: primero faltas / por ingresar, luego vacaciones y descansos (los que no laboran no ensucian la parte de arriba)
      const orden = { FALTA: 0, 'POR INGRESAR': 1, 'TRABAJO ACREDITADO': 2, JUSTIFICADO: 2, COMPENSADO: 2, FERIADO: 3, VACACIONES: 3, DESCANSO: 4 };
      faltas.sort((x, y) => (orden[x.estado] ?? 9) - (orden[y.estado] ?? 9));
      return delDia.concat(faltas);
    }

    function renderizarTodo() {
      recalcularTodasAsistencias();
      const base = registrosDelDiaTablero();
      const fechaSel = fechaTablero();
      document.getElementById('kpi-total-titulo').textContent = fechaSel === hoyIsoLocal() ? 'Total Filtrado Hoy' : `Total del ${fmtFecha(fechaSel)}`;
      const total = base.length;
      const puntuales = base.filter(a => a.estado === 'PUNTUAL').length;
      const tardones = base.filter(a => a.estado === 'TARDANZA').length;
      const enRefrigerio = base.filter(a => a.hora_inicio_refrigerio && !a.hora_fin_refrigerio).length;
      const faltas = base.filter(a => a.estado === 'FALTA').length;
      const totalMinTardanza = base.reduce((acc, a) => acc + (Number(a.minutos_tardanza) || 0), 0);

      document.getElementById('kpi-total').textContent = total;
      document.getElementById('kpi-sub-empresa').textContent = `${filtroRazonActual === 'TODAS' ? empresasCatalogo.length + ' Empresas' : filtroRazonActual} · ${filtroSedeActual === 'TODAS' ? 'Todas las Sedes' : filtroSedeActual}`;
      document.getElementById('kpi-puntuales').textContent = puntuales;
      const porIngresar = base.filter(a => a.estado === 'POR INGRESAR').length;
      const noLaboran = base.filter(a => ['DESCANSO', 'VACACIONES', 'FERIADO', 'COMPENSADO'].includes(a.estado)).length;
      const llegaron = total - porIngresar - noLaboran; // puntualidad solo sobre quienes ya debían haber ingresado
      document.getElementById('kpi-puntualidad-pct').textContent = `${llegaron > 0 ? Math.round((puntuales / llegaron) * 100) : 0}% puntualidad hoy` + (porIngresar ? ` · ${porIngresar} por ingresar` : '') + (noLaboran ? ` · ${noLaboran} descanso/vac.` : '');
      document.getElementById('kpi-tardones').textContent = tardones;
      document.getElementById('kpi-minutos-tardanza').textContent = `${totalMinTardanza} min acumulados`;
      document.getElementById('kpi-refrigerio').textContent = enRefrigerio;
      document.getElementById('kpi-faltas').textContent = faltas;
      const regla2m = enRegla2Marcas(fechaSel);
      document.getElementById('titulo-num-marcas').textContent = regla2m ? '02 Marcaciones' : '04 Marcaciones';
      const badge2m = document.getElementById('badge-regla-2m');
      badge2m.classList.toggle('hidden', !regla2m);
      badge2m.textContent = `⏳ Regla temporal: 2 marcas (ingreso y salida) · ${fmtFecha(REGLA_2_MARCAS.desde)} al ${fmtFecha(REGLA_2_MARCAS.hasta)} · refrigerio auto 1 h`;

      const filtroArea = document.getElementById('filtro-area');
      const valorActualArea = filtroArea.value || 'TODAS';
      const jefsFiltro = jefaturasVisibles();
      filtroArea.innerHTML = `<option value="TODAS">Todas las Jefaturas (${jefsFiltro.length})</option>` +
        jefsFiltro.map(j => `<option value="${escHtml(j)}">${escHtml(j)}</option>`).join('');
      filtroArea.value = jefsFiltro.includes(valorActualArea) ? valorActualArea : 'TODAS';

      const formArea = document.getElementById('emp-area'), formPuesto = document.getElementById('emp-puesto'), formHor = document.getElementById('emp-horario');
      const [vA, vP, vH] = [formArea.value, formPuesto.value, formHor.value];
      formArea.innerHTML = areasCatalogo.map(a => `<option value="${a.id}">${escHtml(a.nombre)}</option>`).join('');
      formPuesto.innerHTML = puestosCatalogo.map(p => `<option value="${p.id}">${escHtml(p.nombre)}</option>`).join('');
      formHor.innerHTML = horarios.map(h => `<option value="${h.id}">${h.codigo} (${h.hora_entrada.slice(0, 5)}-${h.hora_salida.slice(0, 5)})</option>`).join('');
      if (vA) formArea.value = vA;
      poblarSubAreasForm();
      if (vP) formPuesto.value = vP;
      formHor.value = vH || String((horarios.find(h => h.codigo === 'T2') || horarios[0] || {}).id || '');

      const progSel = document.getElementById('prog-empleado');
      const valProg = progSel.value || '2';
      progSel.innerHTML = empleados.map(e => `<option value="${e.id}">${e.dni} - ${e.apellidos}, ${e.nombres}</option>`).join('');
      progSel.value = valProg;

      const repSel = document.getElementById('rep-colaborador');
      const valRep = repSel.value || 'TODOS';
      repSel.innerHTML = `<option value="TODOS">👥 Resumen de todos los colaboradores</option>` +
        empleados.map(e => `<option value="${e.id}">${e.dni} - ${e.apellidos}, ${e.nombres}</option>`).join('');
      repSel.value = valRep;

      renderizarTablaAsistencia();
      renderizarTablaEmpleados();
      renderizarTablaHorarios();
      renderizarProgramacionMensual();
      renderizarMatrizSemanal();
      renderizarReporteColaborador();
      if (!document.getElementById('tab-tardanzas').classList.contains('hidden')) renderizarTardanzas();
      if (!document.getElementById('tab-validar').classList.contains('hidden')) renderizarValidaciones();
      if (!document.getElementById('tab-emergencias').classList.contains('hidden')) renderizarEmergencias();
      actualizarBadgeValidar();
    }

    function seleccionarKpi(estado) {
      filtroEstadoActual = estado;
      document.getElementById('badge-filtro-activo').textContent = `Mostrando: ${etiquetaEstado(estado)}`;
      document.getElementById('alerta-tardones-rrhh').classList.toggle('hidden', estado !== 'TARDANZA');
      renderizarTablaAsistencia();
    }

    function renderizarTablaAsistencia() {
      const areaSeleccionada = document.getElementById('filtro-area').value;
      const textoBusqueda = document.getElementById('busqueda-dni').value.trim().toLowerCase();

      const filas = registrosDelDiaTablero().filter(a => {
        const emp = empleados.find(e => e.id === a.empleado) || {};
        if (areaSeleccionada !== 'TODAS' && emp.nombre_area !== areaSeleccionada) return false;
        if (textoBusqueda && !a.dni.includes(textoBusqueda) && !(a.nombre_completo || '').toLowerCase().includes(textoBusqueda)) return false;
        if (filtroEstadoActual === 'TODOS') return true;
        if (filtroEstadoActual === 'EN_REFRIGERIO') return Boolean(a.hora_inicio_refrigerio && !a.hora_fin_refrigerio);
        return a.estado === filtroEstadoActual;
      });

      document.getElementById('tabla-asistencias-body').innerHTML = filas.map(a => {
        const emp = empleados.find(e => e.id === a.empleado) || {};
        const hor = a._turno || { codigo: '—', nombre: 'Sin turno (Descanso)', hora_entrada: null, hora_salida: null, tiene_refrigerio: false };
        const rs = obtenerRazonEmp(a.empleado);
        const fmt = (h) => h ? h.slice(0, 5) : '--:--';
        const alertaRef = alertasJornada(a);
        const celdaSobretiempo = a.sobretiempo_min > 0
          ? `<span class="font-extrabold text-emerald-700">+${fmtHM(a.sobretiempo_min)} h</span><div class="text-[10px] text-emerald-700">✅ aprobado</div>`
          : (a.minutos_extra_salida >= UMBRAL_VALIDACION
              ? (a._valST && a._valST.decision === 'RECHAZADO'
                  ? `<span class="text-slate-400 line-through">+${fmtHM(a.minutos_extra_salida)}</span><div class="text-[10px] text-slate-500">❌ rechazado</div>`
                  : `<span class="font-bold text-amber-700">+${fmtHM(a.minutos_extra_salida)}</span><div><button onclick="irAValidar('${a.fecha}')" class="text-[10px] font-bold text-amber-800 underline">⏳ por validar</button></div>`)
              : a.minutos_extra_salida > 0
              ? `<span class="text-slate-400">+${a.minutos_extra_salida}m</span><div class="text-[10px] text-slate-400">(&lt; ${UMBRAL_VALIDACION} min)</div>`
              : `<span class="text-slate-400">0:00</span>`);

        let infoAlm = '';
        const celdaRef2m = `<span class="text-[10px] font-sans font-bold ${hor.tiene_refrigerio ? 'text-amber-700' : 'text-slate-400'}">${hor.tiene_refrigerio ? 'Auto 1:00 h' : '—'}</span>`;
        if (a._modo2m) {
          infoAlm = '';
        } else if (a.hora_inicio_refrigerio && a.hora_fin_refrigerio) {
          const dur = Math.max(0, horaAMin(a.hora_fin_refrigerio) - horaAMin(a.hora_inicio_refrigerio));
          const exc = Math.max(0, dur - 60);
          infoAlm = `<div class="text-[10px] font-bold ${exc > 0 ? 'text-rose-600' : 'text-emerald-700'}">${dur}m ${exc > 0 ? '(+' + exc + 'm exceso)' : ''}</div>`;
        } else if (a.hora_inicio_refrigerio && !a.hora_fin_refrigerio) {
          infoAlm = `<div class="text-[10px] font-bold text-amber-600">🍽️ En refrigerio...</div>`;
        }

        return `
          <tr class="hover:bg-slate-50 ${(a.estado === 'TARDANZA' || alertaRef) ? 'bg-rose-50/40' : ''}">
            <td class="px-3 py-3 font-mono font-bold text-slate-900">${a.dni}</td>
            <td class="px-3 py-3">
              <div class="font-bold text-slate-900">${a.nombre_completo || (emp.apellidos + ', ' + emp.nombres)}</div>
              <div class="text-xs text-slate-500">${emp.nombre_area || ''} · ${emp.nombre_puesto || ''} <span class="font-semibold text-indigo-700">(${emp.nombre_oficina || 'Caminitos'})</span></div>
            </td>
            <td class="px-3 py-3">
              <span class="px-2 py-1 rounded-md text-[11px] font-bold border inline-block ${claseBadgeRazon(rs)}">${rs}</span>
            </td>
            <td class="px-3 py-3 text-xs">
              <div class="flex items-center gap-1.5">
                <span class="px-1.5 py-0.5 rounded bg-slate-800 text-white font-mono font-bold text-[11px]">${hor.codigo}</span>
                <span class="font-semibold text-slate-800">${hor.nombre}</span>
              </div>
              <div class="text-[11px] text-slate-500">${fmt(hor.hora_entrada)} - ${fmt(hor.hora_salida)} · ${hor.tiene_refrigerio ? 'Refrig. 1:00h' : 'Sin Refrig.'}</div>
            </td>
            <td class="px-3 py-3 text-center font-mono font-bold bg-indigo-50/30 ${a.estado === 'TARDANZA' ? 'text-rose-600' : ''}">${fmt(a.hora_entrada)}${a.anticipado_min
              ? `<div class="text-[10px] font-bold ${a.extra_ingreso_min ? 'text-emerald-700' : 'text-sky-700'}">⏰ ${a.anticipado_min} min antes${a._valIA && a._valIA.decision !== 'PENDIENTE' ? ' · ' + (a.extra_ingreso_min ? '✅ ' + a.extra_ingreso_min + ' min' : '❌') : ''}</div>` : ''}</td>
            <td class="px-3 py-3 text-center font-mono bg-amber-50/30">${a._modo2m ? celdaRef2m : fmt(a.hora_inicio_refrigerio)}</td>
            <td class="px-3 py-3 text-center font-mono bg-amber-50/30">${a._modo2m ? celdaRef2m : fmt(a.hora_fin_refrigerio) + infoAlm}</td>
            <td class="px-3 py-3 text-center font-mono bg-indigo-50/30">${fmt(a.hora_salida)}</td>
            <td class="px-3 py-3 text-center font-bold ${a.minutos_tardanza > 0 ? 'text-rose-600' : 'text-slate-400'}">
              ${a.minutos_tardanza > 0 ? '+' + a.minutos_tardanza + ' min' : '0 min'}
            </td>
            <td class="px-3 py-3 text-center font-bold">${a.horas_trabajadas} h</td>
            <td class="px-3 py-3 text-center bg-emerald-50/30">${celdaSobretiempo}</td>
            <td class="px-3 py-3 text-center space-y-1">
              <span class="px-2.5 py-1 rounded-full font-bold inline-block ${a.estado === 'PUNTUAL' ? 'bg-emerald-100 text-emerald-700' : a.estado === 'TARDANZA' ? 'bg-rose-100 text-rose-700' : a.estado === 'VACACIONES' ? 'bg-sky-100 text-sky-800' : a.estado === 'FERIADO' ? 'bg-fuchsia-100 text-fuchsia-800' : a.estado === 'COMPENSADO' ? 'bg-teal-100 text-teal-800' : a.estado === 'DESCANSO' ? 'bg-slate-100 text-slate-500' : a.estado === 'FALTA' ? (a._valSM && a._valSM.decision === 'FALTA' ? 'bg-rose-600 text-white' : 'bg-orange-100 text-orange-800 border border-orange-300') : a.estado === 'JUSTIFICADO' ? 'bg-indigo-100 text-indigo-800' : a.estado === 'TRABAJO ACREDITADO' ? 'bg-emerald-50 text-emerald-800 border border-emerald-300' : 'bg-slate-200 text-slate-700'}" ${a._valSM ? `title="${escHtml((ETIQ_DECISION[a._valSM.decision] || '') + (a._valSM.comentario ? ': ' + a._valSM.comentario : '') + (a._valSM.validado_por_nombre ? ' · ' + a._valSM.validado_por_nombre : ''))}"` : a.estado === 'FALTA' ? 'title="RIT art. 19: la falta de marcación no es inasistencia automática; la jefatura debe validar"' : ''}>
                ${etiquetaEstado(a.estado, a)}
              </span>
              ${alertaRef ? `<div class="text-[10px] font-extrabold text-rose-700 bg-rose-100 border border-rose-300 rounded px-1.5 py-0.5">${alertaRef}</div>` : ''}
            </td>
            <td class="px-3 py-3 text-center">
              ${a.virtual ? `<span class="text-[10px] text-slate-400">${a.estado === 'POR INGRESAR' ? 'Ingresa ' + fmt(hor.hora_entrada) : a.estado === 'FALTA' && !(a._valSM && a._valSM.decision !== 'PENDIENTE') ? `<button onclick="irAValidar('${a.fecha}')" class="font-bold text-orange-700 underline">Validar</button>` : '—'}</span>` : `<button onclick="eliminarMarcacionIndividual(${a.id})" title="Eliminar esta marcación" class="px-2 py-1 rounded bg-rose-100 hover:bg-rose-200 text-rose-700 font-bold text-xs transition">
                🗑️
              </button>`}
            </td>
          </tr>
        `;
      }).join('');
    }

    // SEGUNDA MODIFICACIÓN 01: Renderiza la tabla con SEDE pero sin la columna fija de TURNO
    function renderizarTablaEmpleados() {
      const lista = empleados.filter(e => {
        if (filtroRazonActual !== 'TODAS' && obtenerRazonEmp(e.id) !== filtroRazonActual) return false;
        if (filtroSedeActual !== 'TODAS' && (e.nombre_oficina || 'Caminitos') !== filtroSedeActual) return false;
        return true;
      });
      lista.sort((a, b) => (a.nombre_area || '').localeCompare(b.nombre_area || '') ||
                           (a.area_texto || '').localeCompare(b.area_texto || '') || a.apellidos.localeCompare(b.apellidos));
      document.getElementById('total-colaboradores').textContent = `${lista.length} colaboradores`;
      document.getElementById('tabla-empleados-body').innerHTML = lista.map(emp => {
        const rs = obtenerRazonEmp(emp.id);
        const base = horarios.find(h => h.id === emp.horario);
        return `
          <tr class="hover:bg-slate-50">
            <td class="px-3 py-2.5 font-mono font-bold">${escHtml(emp.dni)}</td>
            <td class="px-3 py-2.5 font-bold">${escHtml(emp.apellidos)}, ${escHtml(emp.nombres)}</td>
            <td class="px-3 py-2.5"><span class="px-2 py-0.5 rounded border text-[11px] font-bold ${claseBadgeRazon(rs)}">${escHtml(rs)}</span></td>
            <td class="px-3 py-2.5 font-semibold text-indigo-800">${escHtml(emp.nombre_area)}</td>
            <td class="px-3 py-2.5">${emp.area_texto ? escHtml(emp.area_texto) : '<span class="text-slate-400">—</span>'}</td>
            <td class="px-3 py-2.5">${escHtml(emp.nombre_puesto)}</td>
            <td class="px-3 py-2.5 font-semibold text-indigo-700">${escHtml(emp.nombre_oficina || 'Caminitos')}</td>
            <td class="px-3 py-2.5 font-mono font-bold">${base ? base.codigo : '—'}</td>
            <td class="px-3 py-2.5 text-center">${emp.tiene_huella_registrada
              ? '<span class="px-2 py-0.5 rounded bg-emerald-100 text-emerald-700 font-bold">✔ Registrada</span>'
              : '<span class="px-2 py-0.5 rounded bg-amber-100 text-amber-800 font-bold">Pendiente</span>'}</td>
            ${sesion && sesion.esAdmin ? `<td class="px-3 py-2.5 text-center"><button onclick="editarEmpleado(${emp.id})" title="Editar colaborador" class="px-2 py-1 rounded bg-indigo-100 hover:bg-indigo-200 text-indigo-700 font-bold">✏️</button></td>` : ''}
          </tr>
        `;
      }).join('');
    }

    function renderizarTablaHorarios() {
      document.getElementById('tabla-horarios-body').innerHTML = horarios.map(h => `
        <tr class="hover:bg-slate-50">
          <td class="px-3 py-2.5 font-mono font-extrabold text-indigo-700">${h.codigo}</td>
          <td class="px-3 py-2.5 font-bold">${h.nombre}</td>
          <td class="px-3 py-2.5 text-center font-mono font-bold">${h.hora_entrada.slice(0,5)}</td>
          <td class="px-3 py-2.5 text-center font-mono font-bold">${h.hora_salida.slice(0,5)}</td>
          <td class="px-3 py-2.5 text-center font-mono">
            ${h.tiene_refrigerio
              ? `<span class="px-2 py-0.5 rounded bg-amber-100 text-amber-800 font-bold">${h.horas_refrigerio_texto || '1:00'}</span>`
              : `<span class="px-2 py-0.5 rounded bg-rose-100 text-rose-700 font-bold text-[11px] inline-block leading-tight">Sin refrigerio</span>`}
          </td>
          <td class="px-3 py-2.5 text-center font-mono font-bold">${h.horas_totales_texto || '9:00'}</td>
          <td class="px-3 py-2.5 text-center font-bold text-indigo-600">${h.minutos_tolerancia} min</td>
          ${sesion && sesion.esAdmin ? `<td class="px-3 py-2.5 text-center"><button onclick="editarHorario(${h.id})" title="Editar turno" class="px-2 py-1 rounded bg-indigo-100 hover:bg-indigo-200 text-indigo-700 font-bold">✏️</button></td>` : ''}
        </tr>
      `).join('');
    }

    // SEGUNDA MODIFICACIÓN 02: Calendario de las 52 Semanas del Año (Domingos vacíos por defecto + Rango en desplegable + Horas Semana)
    // ¿El colaborador tiene al menos un día programado en ese mes? (cache que se rehace si cambia la programación)
    let _cacheMesProg = { n: -1, set: new Set() };
    function mesProgramado(empId, fechaIso) {
      const n = Object.keys(mapaTurnosFecha).length;
      if (_cacheMesProg.n !== n) {
        const set = new Set();
        Object.keys(mapaTurnosFecha).forEach(k => { const [id, f] = k.split('_'); set.add(`${id}_${String(f).slice(0, 7)}`); });
        _cacheMesProg = { n, set };
      }
      return _cacheMesProg.set.has(`${empId}_${String(fechaIso).slice(0, 7)}`);
    }

    function obtenerTurnoFecha(empId, d) {
      if (esVacaciones(empId, d.fechaIso)) return ''; // vacaciones aprobadas: no labora
      const k = `${empId}_${d.fechaIso}`;
      if (k in mapaTurnosFecha) return mapaTurnosFecha[k];
      if (d.esDomingo) return ''; // Domingo vacío por defecto
      // Mes ya programado: el día sin turno asignado es DESCANSO (no se usa el turno base)
      if (mesProgramado(empId, d.fechaIso)) return '';
      // Mes sin ninguna programación: se usa el turno base del colaborador (HU_EmpleadoBiometrico.horario)
      const emp = empleados.find(e => e.id === Number(empId));
      const base = emp ? horarios.find(h => h.id === emp.horario) : null;
      const codBase = (base && base.codigo) || 'T2';
      if (d.esSabado) return (base && base.tiene_refrigerio !== false) ? 'T5' : codBase; // jornada completa → sábado T5
      return codBase;
    }

    function calcularHorasSemana(empId, s) {
      return s.dias.reduce((acum, d) => {
        const cod = obtenerTurnoFecha(empId, d);
        if (!cod) return acum;
        const hor = horarios.find(h => h.codigo === cod);
        if (!hor) return acum;
        const hrs = parseInt(String(hor.horas_totales_texto || '0'), 10);
        return acum + (isNaN(hrs) ? 0 : hrs);
      }, 0);
    }

    // Cambiar el turno de un día recalcula la tardanza/horas/sobretiempo de las marcaciones de ese día
    // Se guarda en Django; si falla, se revierte en pantalla y se avisa
    async function cambiarTurnoFecha(empId, fechaIso, cod) {
      const k = `${empId}_${fechaIso}`;
      const anterior = mapaTurnosFecha[k];
      if (cod) mapaTurnosFecha[k] = cod; else delete mapaTurnosFecha[k];
      renderizarTodo();
      mostrarEstadoTurnos(`Guardando ${fechaIso} en Django…`);
      try {
        await guardarAsignacionDjango(empId, fechaIso, cod);
        mostrarEstadoTurnos(cod
          ? `✅ ${fechaIso}: turno ${cod} guardado en Django.`
          : `✅ ${fechaIso}: asignación borrada. Ese día usa el turno base del colaborador (domingo = vacío).`, 'ok');
      } catch (e) {
        if (anterior === undefined) delete mapaTurnosFecha[k]; else mapaTurnosFecha[k] = anterior;
        renderizarTodo();
        mostrarEstadoTurnos(`⚠️ No se guardó ${fechaIso} en Django (${e.message}). Presiona "Sincronizar" y vuelve a intentar.`, 'error');
      }
    }

    // Año del panel mensual: es el mismo selector que el de la vista anual (cal-anio), solo que visible arriba
    async function cambiarAnioProgramacion(valor) {
      const cal = document.getElementById('cal-anio');
      if (cal) cal.value = String(valor);
      await cambiarFiltroCalendario();
      renderizarProgramacionMensual();
    }

    async function cambiarFiltroCalendario() {
      const anio = Number(document.getElementById('cal-anio').value || 2026);
      const selProgAnio = document.getElementById('prog-anio');
      if (selProgAnio) selProgAnio.value = String(anio);
      generar52Semanas(anio);
      renderizarMatrizSemanal();
      if (!aniosAsignacionCargados.has(anio)) {
        mostrarEstadoTurnos(`Cargando turnos ${anio} desde Django…`);
        if (await cargarAsignacionesDesdeDjango(anio)) mostrarEstadoTurnos(`Turnos ${anio} cargados desde Django.`, 'ok');
        renderizarTodo();
      }
    }

    async function aplicarTurnoMasivoAlMes() {
      const empId = Number(document.getElementById('prog-empleado').value || 2);
      const anioSel = Number(document.getElementById('cal-anio').value || 2026);
      const mesFiltro = Number(document.getElementById('cal-mes').value);
      const tLunVie = document.getElementById('masivo-lunvie').value;
      const tSab = document.getElementById('masivo-sabado').value;
      const tDom = document.getElementById('masivo-domingo').value;

      // Solo se envían a Django los días que realmente cambian
      const cambios = [];
      semanasAnio52.forEach(sem => {
        sem.dias.forEach(d => {
          if (mesFiltro !== -1 && (d.mesIndex !== mesFiltro || d.anio !== anioSel)) return;
          const k = `${empId}_${d.fechaIso}`;
          const cod = d.esDomingo ? tDom : d.esSabado ? tSab : tLunVie;
          if ((mapaTurnosFecha[k] || '') === cod) return;
          cambios.push({ fechaIso: d.fechaIso, cod });
          if (cod) mapaTurnosFecha[k] = cod; else delete mapaTurnosFecha[k];
        });
      });
      renderizarTodo();
      if (!cambios.length) { mostrarEstadoTurnos('No hay cambios: esos días ya tenían esos turnos en Django.', 'ok'); return; }

      let hechos = 0;
      const fallidos = [];
      for (let i = 0; i < cambios.length; i += 5) {           // de 5 en 5 para no saturar el servidor
        await Promise.all(cambios.slice(i, i + 5).map(async c => {
          try { await guardarAsignacionDjango(empId, c.fechaIso, c.cod); }
          catch (e) { fallidos.push(c.fechaIso); console.warn(`⚠️ ${c.fechaIso}`, e); }
          hechos++;
        }));
        mostrarEstadoTurnos(`Guardando en Django… ${hechos}/${cambios.length} días`);
      }
      if (fallidos.length) {
        await cargarAsignacionesDesdeDjango(anioSel);         // deja en pantalla lo que de verdad quedó en Django
        renderizarTodo();
        mostrarEstadoTurnos(`⚠️ ${fallidos.length} de ${cambios.length} días no se guardaron (ej. ${fallidos.slice(0, 3).join(', ')}). Se muestra lo que quedó en Django.`, 'error');
      } else {
        mostrarEstadoTurnos(`✅ ${cambios.length} días guardados en Django.`, 'ok');
      }
    }

    function renderizarMatrizSemanal() {
      const empId = Number(document.getElementById('prog-empleado').value || 2);
      const anioSel = Number(document.getElementById('cal-anio').value || 2026);
      const mesFiltro = Number(document.getElementById('cal-mes').value);
      const semanasVisibles = mesFiltro === -1
        ? semanasAnio52
        : semanasAnio52.filter(s => s.dias.some(d => d.mesIndex === mesFiltro && d.anio === anioSel));

      let html = `
        <table class="w-full text-center text-xs border-collapse">
          <thead class="bg-slate-800 text-white sticky top-0 z-10">
            <tr>
              <th class="px-3 py-2.5 border-r border-slate-700 text-left w-28">SEMANA</th>
              <th class="px-2 py-2.5 border-r border-slate-700">Lunes</th>
              <th class="px-2 py-2.5 border-r border-slate-700">Martes</th>
              <th class="px-2 py-2.5 border-r border-slate-700">Miércoles</th>
              <th class="px-2 py-2.5 border-r border-slate-700">Jueves</th>
              <th class="px-2 py-2.5 border-r border-slate-700">Viernes</th>
              <th class="px-2 py-2.5 border-r border-slate-700 bg-indigo-950">Sábado</th>
              <th class="px-2 py-2.5 border-r border-slate-700 bg-rose-950 text-rose-200">Domingo (Vacío default)</th>
              <th class="px-3 py-2.5 bg-emerald-950 text-emerald-200 w-32">HORAS SEMANA</th>
            </tr>
          </thead>
          <tbody>
      `;

      semanasVisibles.forEach(s => {
        const totalHrsSem = calcularHorasSemana(empId, s);
        html += `<tr class="bg-slate-100 font-bold text-slate-700 border-t border-b border-slate-300">
          <td class="px-3 py-1.5 border-r border-slate-300 text-left font-extrabold text-indigo-900">SEMANA ${s.numeroSemana}</td>` +
          s.dias.map(d => `<td class="px-2 py-1.5 border-r border-slate-300 text-[11px] ${d.esDomingo ? 'bg-rose-50 text-rose-800 font-extrabold' : 'text-slate-700'}">${d.diaMes} ${d.nombreMesCorto}</td>`).join('') +
          `<td class="px-2 py-1.5 bg-emerald-50 text-emerald-800 text-[11px] font-extrabold">Total Sem. #${s.numeroSemana}</td>` +
        `</tr>`;

        html += `<tr class="border-b border-slate-300 hover:bg-slate-50/70">
          <td class="px-3 py-2.5 font-extrabold bg-slate-50 border-r border-slate-300 text-indigo-700 text-left">Sem. #${s.numeroSemana}</td>` +
          s.dias.map(d => {
            const actual = obtenerTurnoFecha(empId, d);
            const opciones = `<option value="" ${actual === '' ? 'selected' : ''}>-- Vacío --</option>` +
              horarios.map(h => `<option value="${h.codigo}" ${actual === h.codigo ? 'selected' : ''}>${h.codigo} (${h.hora_entrada.slice(0,5)}-${h.hora_salida.slice(0,5)})</option>`).join('');
            return `<td class="px-1.5 py-2 border-r border-slate-200 ${d.esDomingo ? 'bg-rose-50/40' : ''}">
              <select onchange="cambiarTurnoFecha(${empId}, '${d.fechaIso}', this.value)"
                      class="w-full px-1 py-1 rounded border font-mono font-bold text-[11px] ${actual === '' ? 'border-slate-200 bg-slate-50 text-slate-400' : 'border-indigo-300 bg-white text-slate-900'}">
                ${opciones}
              </select>
            </td>`;
          }).join('') +
          `<td class="px-3 py-2.5 bg-emerald-50/70 font-mono font-extrabold text-sm text-emerald-800">${totalHrsSem}:00 h</td>` +
        `</tr>`;
      });

      html += '</tbody></table>';
      document.getElementById('contenedor-matriz-semanal').innerHTML = html;
    }

    async function guardarNuevoEmpleado(e) {
      e.preventDefault();
      if (!(sesion && sesion.esAdmin)) return;   // solo administradores registran colaboradores
      const dni = document.getElementById('emp-dni').value.trim();
      const nombres = document.getElementById('emp-nombres').value.trim();
      const apellidos = document.getElementById('emp-apellidos').value.trim();
      const idArea = Number(document.getElementById('emp-area').value);
      const idPuesto = Number(document.getElementById('emp-puesto').value);
      const idOficina = Number(document.getElementById('emp-oficina').value || 1);
      const nombreOficina = (oficinasCatalogo.find(o => o.id === idOficina) || {}).nombre || 'Caminitos';
      const razon = document.getElementById('emp-razon').value;
      const idEmpresa = (empresasCatalogo.find(x => x.nombre === razon) || {}).id || null;
      const idHorario = Number(document.getElementById('emp-horario').value) || 2;
      const idSubArea = Number(document.getElementById('emp-sub-area').value) || null;
      if (!/^\d{8}$/.test(dni) && !confirm(`El DNI "${dni}" no tiene 8 dígitos. ¿Guardar de todas formas?`)) return;
      if (empleados.some(x => x.dni === dni && x.id !== empleadoEditandoId)) { alert(`El DNI ${dni} ya está registrado.`); return; }

      // Modo edición: PATCH sobre el colaborador existente (no se crea uno nuevo)
      if (empleadoEditandoId) {
        const previo = empleados.find(x => x.id === empleadoEditandoId) || {};
        if (previo.dni && previo.dni !== dni &&
            !confirm(`Vas a cambiar el DNI ${previo.dni} → ${dni}.\nEl marcador identifica a la persona por este número: si ya tiene rostro registrado con el DNI anterior, habrá que registrarlo de nuevo en el equipo.\n\n¿Continuar?`)) return;
        try {
          const resp = await fetch(`${API_URL}/HU_EmpleadoBiometrico/${empleadoEditandoId}/?format=json`, {
            method: 'PATCH',
            headers: headersAuth(),
            body: JSON.stringify({ dni, nombres, apellidos, id_area: idArea, id_puesto: idPuesto, id_oficina: idOficina, empresa_id: idEmpresa, horario: idHorario, sub_area: idSubArea })
          });
          if (!resp.ok) {
            alert(`⚠️ Django no guardó los cambios (HTTP ${resp.status}): ${(await resp.text()).slice(0, 200)}`);
            return;
          }
          await cargarEmpleadosDesdeDjango();
          alert(`✅ Cambios de ${apellidos}, ${nombres} guardados en Django.`);
        } catch (err) {
          alert('⚠️ No se pudo conectar con Django. Los cambios NO se guardaron.');
          return;
        }
        cancelarEdicionEmpleado();
        renderizarTodo();
        return;
      }
      // Solo se muestra cuando Django lo confirma: el tablero nunca guarda colaboradores por su cuenta
      try {
        const resp = await fetch(`${API_URL}/HU_EmpleadoBiometrico/?format=json`, {
          method: 'POST',
          headers: headersAuth(),
          body: JSON.stringify({ dni, nombres, apellidos, id_area: idArea, id_puesto: idPuesto, id_oficina: idOficina, empresa_id: idEmpresa, horario: idHorario, sub_area: idSubArea, tiene_huella_registrada: false, activo: true })
        });
        if (!resp.ok) {
          alert(`⚠️ Django no registró al colaborador (HTTP ${resp.status}): ${(await resp.text()).slice(0, 200)}`);
          return;
        }
        await cargarEmpleadosDesdeDjango();
        alert(`✅ ${apellidos}, ${nombres} registrado en Django.`);
      } catch (err) {
        alert('⚠️ No se pudo conectar con Django. El colaborador NO se registró.');
        return;
      }
      e.target.reset();
      renderizarTodo();
    }

    async function guardarNuevoHorario(e) {
      e.preventDefault();
      if (!(sesion && sesion.esAdmin)) return;   // solo administradores crean turnos
      const cod = document.getElementById('hor-codigo').value.trim();
      const nom = document.getElementById('hor-nombre').value.trim();
      const hEnt = document.getElementById('hor-entrada').value + ':00';
      const hSal = document.getElementById('hor-salida').value + ':00';
      const tieneRef = document.getElementById('hor-tiene-ref').value === 'SI';
      const tol = Number(document.getElementById('hor-tolerancia').value);
      // Turno que cruza medianoche (ej. 16:00-00:00): la salida es del día siguiente
      const hrsNetas = (Math.max(0, minutosJornada(hEnt, hSal) - (tieneRef ? 60 : 0)) / 60).toFixed(2);

      if (!/^T\d+$/i.test(cod)) { alert('El código debe tener el formato T + número (ej. T9).'); return; }
      // Evita registrar dos veces el mismo código de turno
      if (horarios.some(h => (h.codigo || '').toUpperCase() === cod.toUpperCase() && h.id !== horarioEditandoId)) {
        alert(`El turno ${cod} ya existe en Django. Usa otro código (ej. T${horarios.length + 1}).`);
        return;
      }

      const previo = horarioEditandoId ? horarios.find(h => h.id === horarioEditandoId) : null;
      if (previo) {
        // Aviso: el cambio afecta a todos los días donde ya se usa este turno
        const nBase = empleados.filter(x => x.horario === previo.id).length;
        const nDias = Object.values(mapaTurnosFecha).filter(c => c === previo.codigo).length;
        if ((nBase || nDias) && !confirm(`El turno ${previo.codigo} está en uso: turno base de ${nBase} colaborador(es) y ${nDias} día(s) programados.\nLa tardanza y las horas de esos días se calcularán con el horario nuevo.\n\n¿Guardar cambios?`)) return;
      }
      // Conserva el horario de refrigerio real si el turno ya lo tenía
      const refIni = tieneRef ? ((previo && previo.tiene_refrigerio && previo.hora_inicio_refrigerio) || '13:00:00') : '00:00:00';
      const refFin = tieneRef ? ((previo && previo.tiene_refrigerio && previo.hora_fin_refrigerio) || '14:00:00') : '00:00:00';
      const body = {
        nombre: `${cod.toUpperCase()} - ${nom} (${hEnt.slice(0,5)}-${hSal.slice(0,5)} | ${tieneRef ? 'Refrig. 1:00h' : 'Sin Refrigerio'})`,
        hora_entrada: hEnt,
        hora_inicio_refrigerio: refIni,
        hora_fin_refrigerio: refFin,
        hora_salida: hSal,
        minutos_tolerancia: tol,
        horas_jornada_diaria: hrsNetas,
        activo: true
      };

      try {
        const url = previo ? `${API_URL}/HU_HorarioTurno/${previo.id}/?format=json` : `${API_URL}/HU_HorarioTurno/?format=json`;
        const resp = await fetch(url, { method: previo ? 'PATCH' : 'POST', headers: headersAuth(), body: JSON.stringify(body) });
        if (resp.ok) {
          alert(`✅ Turno ${cod} ${previo ? 'actualizado' : 'guardado'} en Django (HU_HorarioTurno).`);
        } else {
          alert(`⚠️ Django rechazó el turno ${cod} (código ${resp.status}): ${(await resp.text()).slice(0, 200)}`);
          return;
        }
      } catch (err) {
        alert('⚠️ No se pudo conectar con el servidor. El turno no se guardó.');
        return;
      }
      cancelarEdicionHorario();
      await cargarHorariosDesdeDjango();
    }

    // ===================== EDICIÓN DE COLABORADORES Y TURNOS (solo administradores) =====================
    let empleadoEditandoId = null;
    let horarioEditandoId = null;

    function editarEmpleado(id) {
      const emp = empleados.find(x => x.id === id);
      if (!emp || !(sesion && sesion.esAdmin)) return;
      empleadoEditandoId = id;
      document.getElementById('emp-razon').value = obtenerRazonEmp(id);
      document.getElementById('emp-dni').value = emp.dni;
      document.getElementById('emp-nombres').value = emp.nombres;
      document.getElementById('emp-apellidos').value = emp.apellidos;
      if (emp.id_area) document.getElementById('emp-area').value = String(emp.id_area);
      poblarSubAreasForm(emp.sub_area);
      if (emp.id_puesto) document.getElementById('emp-puesto').value = String(emp.id_puesto);
      document.getElementById('emp-oficina').value = String(emp.id_oficina || 1);
      if (emp.horario) document.getElementById('emp-horario').value = String(emp.horario);
      document.getElementById('emp-form-titulo').textContent = `✏️ Editando: ${emp.apellidos}, ${emp.nombres}`;
      document.getElementById('emp-btn-guardar').textContent = '💾 Guardar cambios';
      document.getElementById('emp-acciones-edicion').classList.remove('hidden');
      document.getElementById('form-empleado').scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    function cancelarEdicionEmpleado() {
      empleadoEditandoId = null;
      document.getElementById('form-empleado').reset();
      poblarSubAreasForm();
      document.getElementById('emp-form-titulo').textContent = 'Registrar Colaborador';
      document.getElementById('emp-btn-guardar').textContent = '+ Guardar Colaborador con Razón Social y Sede';
      document.getElementById('emp-acciones-edicion').classList.add('hidden');
    }

    // No se borra: se marca activo=false para conservar su historial de asistencia
    async function desactivarEmpleado() {
      if (!(sesion && sesion.esAdmin)) return;
      const emp = empleados.find(x => x.id === empleadoEditandoId);
      if (!emp) return;
      if (!confirm(`¿Desactivar a ${emp.apellidos}, ${emp.nombres} (DNI ${emp.dni})?\n\nDejará de aparecer en el tablero y la programación. Su historial de asistencia se conserva y se puede reactivar desde Django.`)) return;
      try {
        const resp = await fetch(`${API_URL}/HU_EmpleadoBiometrico/${emp.id}/?format=json`, {
          method: 'PATCH', headers: headersAuth(), body: JSON.stringify({ activo: false })
        });
        if (!resp.ok) { alert(`⚠️ Django no desactivó al colaborador (HTTP ${resp.status}).`); return; }
      } catch (err) { alert('⚠️ No se pudo conectar con Django.'); return; }
      cancelarEdicionEmpleado();
      await cargarEmpleadosDesdeDjango();
      renderizarTodo();
      alert(`✅ ${emp.apellidos}, ${emp.nombres} desactivado.`);
    }

    function editarHorario(id) {
      const h = horarios.find(x => x.id === id);
      if (!h || !(sesion && sesion.esAdmin)) return;
      horarioEditandoId = id;
      document.getElementById('hor-codigo').value = h.codigo;
      document.getElementById('hor-nombre').value = h.nombre;
      document.getElementById('hor-entrada').value = h.hora_entrada.slice(0, 5);
      document.getElementById('hor-salida').value = h.hora_salida.slice(0, 5);
      document.getElementById('hor-tiene-ref').value = h.tiene_refrigerio ? 'SI' : 'NO';
      document.getElementById('hor-tolerancia').value = h.minutos_tolerancia;
      document.getElementById('hor-form-titulo').textContent = `✏️ Editando turno ${h.codigo}`;
      document.getElementById('hor-btn-guardar').textContent = '💾 Guardar cambios del turno';
      document.getElementById('hor-btn-cancelar').classList.remove('hidden');
      document.getElementById('form-horario').scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    function cancelarEdicionHorario() {
      horarioEditandoId = null;
      document.getElementById('form-horario').reset();
      document.getElementById('hor-form-titulo').textContent = 'Agregar Regla de Turno';
      document.getElementById('hor-btn-guardar').textContent = '+ Guardar Regla de Turno';
      document.getElementById('hor-btn-cancelar').classList.add('hidden');
    }

    function cambiarTab(tabId) {
      if (sesion && sesion.soloRemoto) tabId = 'remoto';
      // Solo administradores: registrar colaboradores (2), crear turnos (3) y roles (9). La 11 la ven también las jefaturas (solo su equipo)
      if (['empleados', 'horarios', 'roles'].includes(tabId) && !(sesion && sesion.esAdmin)) tabId = 'dashboard';
      if (tabId === 'remoto' && !puedeMarcarRemoto()) tabId = 'dashboard';
      // Botones con permiso propio: conservan su clase y siguen ocultos para quien no lo tiene
      const prefijo = btn => btn.classList.contains('solo-admin') ? 'solo-admin ' + (sesion && sesion.esAdmin ? '' : 'hidden ')
        : btn.classList.contains('solo-remoto') ? 'solo-remoto ' + (puedeMarcarRemoto() ? '' : 'hidden ') : '';
      ['dashboard', 'empleados', 'horarios', 'asignacion', 'tardanzas', 'validar', 'reportes', 'emergencias', 'roles', 'remoto', 'supervision'].forEach(t => {
        document.getElementById('tab-' + t).classList.add('hidden');
        const btn = document.getElementById('tab-btn-' + t);
        btn.className = prefijo(btn) + 'px-4 py-2 rounded-lg text-xs font-bold text-slate-700 hover:bg-slate-100';
      });
      document.getElementById('tab-' + tabId).classList.remove('hidden');
      const activo = document.getElementById('tab-btn-' + tabId);
      activo.className = prefijo(activo) + 'px-4 py-2 rounded-lg text-xs font-bold bg-indigo-600 text-white';
      if (tabId === 'supervision') window.huelleroEquipo = equipoSupervision();   // a quién puede ver en la pestaña 11
      window.dispatchEvent(new CustomEvent('huellero:tab', { detail: tabId }));   // pestaña 10 enciende/apaga cámara y GPS
      if (tabId === 'tardanzas') renderizarTardanzas();
      if (tabId === 'validar') renderizarValidaciones();
      if (tabId === 'emergencias') renderizarEmergencias();
      if (tabId === 'roles') window.dispatchEvent(new Event('huellero:roles'));   // pestaña Angular (fase 2)
    }

    // ===================== 5. TARDANZAS Y RÉCORD DEL MES =====================
    const META_PUNTUALIDAD = 95;   // % meta (línea punteada por área)
    const RACHA_FUEGO = 5;         // días seguidos puntual para mostrar 🔥
    const TAR_COLOR = {
      fer: '#f0abfc', comp: '#5eead4', pun: '#10b981', fal: '#ea580c', falc: '#e11d48', jus: '#94a3b8', acr: '#6ee7b7', des: '#e2e8f0', vac: '#7dd3fc', lib: '#a5b4fc', pend: '#f1f5f9', sin: '#f8fafc', fut: '#f8fafc'
    };
    const TAR_ETIQ = {
      pun: '✓ Puntual', fal: '⚠️ Sin marcación · por validar con la jefatura', des: 'Descanso', fer: '🎉 Feriado', comp: '🔄 Descanso compensado con su saldo', vac: '🏖️ Vacaciones', lib: 'Día libre trabajado',
      falc: '✕ Falta (validada por la jefatura)', jus: 'Justificado (validado por la jefatura)', acr: 'Trabajó sin marcar (acreditado por la jefatura)', pend: 'Hoy · aún sin marcación', sin: 'Sin datos (antes de su primera marcación)', fut: 'Por venir'
    };
    const colorTardanza = m => m <= 5 ? '#fde68a' : m <= 15 ? '#fbbf24' : m <= 30 ? '#f59e0b' : '#b45309';

    function mesTardanzas() {
      const inp = document.getElementById('tar-mes');
      if (inp && !inp.value) inp.value = hoyIsoLocal().slice(0, 7);
      const [anio, mes] = ((inp && inp.value) || hoyIsoLocal().slice(0, 7)).split('-').map(Number);
      return { anio, mes0: mes - 1 };
    }

    async function cambiarMesTardanzas() {
      const { anio, mes0 } = mesTardanzas();
      const previo = mes0 === 0 ? anio - 1 : anio;
      for (const y of new Set([anio, previo])) {
        if (!aniosAsignacionCargados.has(y)) await cargarAsignacionesDesdeDjango(y);
      }
      renderizarTardanzas();
    }

    function poblarFiltrosTardanzas() {
      const selJ = document.getElementById('tar-jefatura'), selA = document.getElementById('tar-area');
      const jefs = jefaturasVisibles();
      const valJ = selJ.value;
      selJ.innerHTML = (sesion && sesion.esAdmin ? `<option value="TODAS">🏢 Todas las jefaturas (${jefs.length})</option>` : '') +
        jefs.map(j => `<option value="${escHtml(j)}">${escHtml(j)}</option>`).join('');
      selJ.value = jefs.includes(valJ) || valJ === 'TODAS' ? valJ : (selJ.options[0] ? selJ.options[0].value : '');
      const jef = selJ.value;
      const areas = [...new Set(empleados.filter(e => jef === 'TODAS' || e.nombre_area === jef).map(e => e.area_texto).filter(Boolean))].sort();
      const valA = selA.value;
      selA.innerHTML = `<option value="TODAS">Todas las áreas (${areas.length})</option>` + areas.map(a => `<option value="${escHtml(a)}">${escHtml(a)}</option>`).join('');
      selA.value = areas.includes(valA) ? valA : 'TODAS';
    }

    // Récord día por día de cada colaborador del filtro. Las faltas se calculan igual que en el tablero diario:
    // día con turno, sin marcación y ya pasado (hoy no cuenta como falta). Antes de la primera marcación
    // del colaborador en el sistema no se cuentan faltas (colaboradores nuevos).
    function calcularRecordMes(anio, mes0, jef, area) {
      const hoy = hoyIsoLocal();
      const ultimo = new Date(anio, mes0 + 1, 0).getDate();
      const dias = [];
      for (let d = 1; d <= ultimo; d++) {
        const fechaIso = `${anio}-${String(mes0 + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
        dias.push({ ...infoDiaDesdeFecha(fechaIso), dow: new Date(anio, mes0, d).getDay() });
      }
      const porClave = {}, primera = {};
      asistencias.forEach(a => {
        if (!a.fecha) return;
        porClave[`${a.empleado}_${a.fecha}`] = a;
        if (a._orig && a._orig.hora_entrada && (!primera[a.empleado] || a.fecha < primera[a.empleado])) primera[a.empleado] = a.fecha;
      });
      const lista = empleados.filter(e =>
        (jef === 'TODAS' || e.nombre_area === jef) &&
        (area === 'TODAS' || (e.area_texto || SIN_AREA) === area) &&
        (filtroRazonActual === 'TODAS' || obtenerRazonEmp(e.id) === filtroRazonActual) &&
        (filtroSedeActual === 'TODAS' || (e.nombre_oficina || 'Caminitos') === filtroSedeActual));

      const filas = lista.map(e => {
        const celdas = dias.map(d => {
          if (d.fechaIso > hoy) return { t: 'fut', d };
          const a = porClave[`${e.id}_${d.fechaIso}`];
          if (a) {
            let t = { TARDANZA: 'tar', PUNTUAL: 'pun', FALTA: 'fal', VACACIONES: 'vac', FERIADO: 'fer', DESCANSO: 'des', 'DÍA LIBRE TRABAJADO': 'lib', JUSTIFICADO: 'jus', COMPENSADO: 'comp', 'TRABAJO ACREDITADO': 'acr' }[a.estado] || 'pun';
            if (t === 'fal' && a._valSM && a._valSM.decision === 'FALTA') t = 'falc';
            if (t === 'fal' && d.fechaIso === hoy) return { t: 'pend', d, hor: a._turno };
            return { t, d, m: a.minutos_tardanza || 0, ent: a.hora_entrada, hor: a._turno };
          }
          const cod = obtenerTurnoFecha(e.id, d);
          const hor = cod ? horarios.find(h => h.codigo === cod) : null;
          if (!hor) return { t: esVacaciones(e.id, d.fechaIso) ? 'vac' : 'des', d };
          const v = validacionDe(e.id, d.fechaIso, 'SIN_MARCACION');
          if (!v && feriadoDe(d.fechaIso)) return { t: 'fer', d, hor };
          if (d.fechaIso === hoy) return { t: 'pend', d, hor };
          if (!primera[e.id] || d.fechaIso < primera[e.id]) return { t: 'sin', d, hor };
          const tv = v ? { FALTA: 'falc', JUSTIFICADO: 'jus', APROBADO: 'comp', TRABAJO_ACREDITADO: 'acr' }[v.decision] : null;
          return { t: tv || 'fal', d, hor };
        });
        const cnt = t => celdas.filter(c => c.t === t).length;
        const tar = cnt('tar'), pun = cnt('pun'), fal = cnt('fal') + cnt('falc'), pend = cnt('fal');
        const min = celdas.reduce((s, c) => s + (c.t === 'tar' ? c.m : 0), 0);
        let racha = 0;
        for (let i = celdas.length - 1; i >= 0; i--) {
          const t = celdas[i].t;
          if (t === 'pun') racha++; else if (t === 'tar' || t === 'fal' || t === 'falc') break;
        }
        const base = pun + tar + fal;
        return { e, celdas, tar, pun, fal, pend, min, racha, trab: pun + tar, pct: base ? Math.round(100 * pun / base) : null };
      });
      const tot = filas.reduce((s, f) => ({ pun: s.pun + f.pun, tar: s.tar + f.tar, fal: s.fal + f.fal, pend: s.pend + f.pend, min: s.min + f.min }), { pun: 0, tar: 0, fal: 0, pend: 0, min: 0 });
      const baseTot = tot.pun + tot.tar + tot.fal;
      tot.pct = baseTot ? Math.round(100 * tot.pun / baseTot) : null;
      return { dias, filas, tot };
    }

    function tooltipTardanzas(el, html) {
      const tip = document.getElementById('tar-tip');
      el.addEventListener('mouseenter', () => { tip.innerHTML = html; tip.classList.remove('hidden'); });
      el.addEventListener('mouseleave', () => tip.classList.add('hidden'));
      el.addEventListener('mousemove', ev => { tip.style.left = (ev.clientX + 14) + 'px'; tip.style.top = (ev.clientY + 14) + 'px'; });
    }

    function renderizarTardanzas() {
      if (!document.getElementById('tar-jefatura')) return;
      poblarFiltrosTardanzas();
      const { anio, mes0 } = mesTardanzas();
      const jef = document.getElementById('tar-jefatura').value || 'TODAS';
      const area = document.getElementById('tar-area').value || 'TODAS';
      const r = calcularRecordMes(anio, mes0, jef, area);
      const hoy = hoyIsoLocal();
      const nomMes = `${mesesCortos[mes0]} ${anio}`;
      document.querySelectorAll('.tar-meta').forEach(x => x.textContent = META_PUNTUALIDAD);

      // Comparación con el mes anterior (solo si su programación está cargada)
      const anioPrev = mes0 === 0 ? anio - 1 : anio, mesPrev = mes0 === 0 ? 11 : mes0 - 1;
      let compara = '';
      if (aniosAsignacionCargados.has(anioPrev)) {
        const p = calcularRecordMes(anioPrev, mesPrev, jef, area).tot.pct;
        if (p !== null && r.tot.pct !== null) {
          const dif = r.tot.pct - p;
          compara = ` · ${dif > 0 ? '▲' : dif < 0 ? '▼' : '='} ${Math.abs(dif)} pts vs ${mesesCortos[mesPrev]}`;
        }
      }
      const perfectos = r.filas.filter(f => f.trab && !f.tar && !f.fal);
      const conDatos = r.filas.filter(f => f.trab || f.fal).length;
      const diasTrans = r.dias.filter(d => d.fechaIso <= hoy).length;
      const kpi = (t, v, s, cls) => `<div class="bg-white border border-slate-200 rounded-xl p-4 shadow-sm"><div class="text-[11px] font-bold text-slate-500 uppercase">${t}</div><div class="text-3xl font-extrabold ${cls}">${v}</div><div class="text-[11px] text-slate-500">${s}</div></div>`;
      document.getElementById('tar-kpis').innerHTML =
        kpi('Puntualidad del mes', r.tot.pct === null ? '—' : r.tot.pct + ' %', `meta ${META_PUNTUALIDAD} %${compara}`, r.tot.pct !== null && r.tot.pct >= META_PUNTUALIDAD ? 'text-emerald-700' : 'text-amber-600') +
        kpi('Tardanzas', r.tot.tar, `${nomMes} · ${diasTrans} días transcurridos`, 'text-amber-600') +
        kpi('Minutos de tardanza', r.tot.min, `≈ ${(r.tot.min / 60).toFixed(1)} horas`, 'text-amber-700') +
        kpi('Sin marcación / falta', r.tot.fal, `${r.tot.pend} por validar · ${r.tot.fal - r.tot.pend} faltas validadas`, 'text-orange-700') +
        kpi('Récord perfecto', `${perfectos.length} / ${conDatos}`, 'colaboradores sin tardanzas ni días sin marcar', 'text-indigo-700');

      // Cuadro de honor
      const medallas = ['🥇', '🥈', '🥉'];
      const honor = perfectos.sort((a, b) => b.trab - a.trab || a.e.apellidos.localeCompare(b.e.apellidos));
      document.getElementById('tar-honor').innerHTML = honor.length
        ? honor.slice(0, 12).map((f, i) => `<li class="flex items-center gap-2"><span class="w-6 text-center">${medallas[i] || '⭐'}</span><span class="font-bold truncate">${escHtml(f.e.apellidos)}, ${escHtml(f.e.nombres.split(' ')[0])}</span><span class="text-[10px] text-slate-500 ml-auto whitespace-nowrap">${escHtml(f.e.area_texto || f.e.nombre_area)} · ${f.trab} días</span></li>`).join('') +
          (honor.length > 12 ? `<li class="text-[11px] text-slate-500 pl-8">… y ${honor.length - 12} más</li>` : '')
        : '<li class="text-slate-400">Nadie todavía en este mes.</li>';

      // Ranking por minutos
      const rk = r.filas.filter(f => f.min).sort((a, b) => b.min - a.min).slice(0, 10);
      const maxMin = rk.length ? rk[0].min : 1;
      const rkEl = document.getElementById('tar-ranking');
      rkEl.innerHTML = rk.length ? '' : '<div class="text-xs text-slate-400">Sin tardanzas en este mes 🎉</div>';
      rk.forEach(f => {
        const row = document.createElement('div');
        row.className = 'flex items-center gap-3 text-xs';
        row.innerHTML = `<div class="w-44 truncate font-bold">${escHtml(f.e.apellidos)}, ${escHtml(f.e.nombres.split(' ')[0])}</div>
          <div class="flex-1 h-4 bg-slate-100 rounded"><div class="h-4" style="width:${Math.max(2, 100 * f.min / maxMin)}%;background:#f59e0b;border-radius:0 4px 4px 0"></div></div>
          <div class="w-28 text-right"><b>${f.min} min</b> · ${f.tar} tard.</div>`;
        tooltipTardanzas(row, `<b>${escHtml(f.e.apellidos)}, ${escHtml(f.e.nombres)}</b><br>${escHtml(f.e.area_texto || f.e.nombre_area)}<br>${f.tar} tardanzas · ${f.min} min acumulados<br>Promedio ${Math.round(f.min / f.tar)} min por tardanza`);
        rkEl.appendChild(row);
      });

      // % por área
      const grupos = {};
      r.filas.forEach(f => {
        const k = f.e.area_texto || SIN_AREA;
        grupos[k] = grupos[k] || { pun: 0, tar: 0, fal: 0, n: 0 };
        grupos[k].pun += f.pun; grupos[k].tar += f.tar; grupos[k].fal += f.fal; grupos[k].n++;
      });
      const filasArea = Object.entries(grupos).map(([a, g]) => ({ a, ...g, base: g.pun + g.tar + g.fal }))
        .filter(g => g.base).map(g => ({ ...g, pct: Math.round(100 * g.pun / g.base) })).sort((x, y) => y.pct - x.pct);
      const minPct = filasArea.length ? Math.min(...filasArea.map(g => g.pct)) : 100;
      const x0 = minPct >= 75 ? 70 : minPct >= 45 ? 40 : 0;   // eje recortado para ver diferencias
      const arEl = document.getElementById('tar-areas');
      arEl.innerHTML = filasArea.length ? '' : '<div class="text-xs text-slate-400">Sin datos en este mes.</div>';
      filasArea.forEach(g => {
        const row = document.createElement('div');
        row.className = 'flex items-center gap-3 text-xs';
        const w = Math.max(1, (g.pct - x0) / (100 - x0) * 100), meta = (META_PUNTUALIDAD - x0) / (100 - x0) * 100;
        row.innerHTML = `<div class="w-36 truncate font-bold">${escHtml(g.a)}</div>
          <div class="flex-1 h-4 bg-slate-100 rounded relative">
            <div class="h-4" style="width:${w}%;background:#6366f1;border-radius:0 4px 4px 0"></div>
            <div class="absolute -top-1 -bottom-1 border-l-2 border-dashed border-slate-500" style="left:${meta}%"></div>
          </div>
          <div class="w-20 text-right"><b>${g.pct} %</b> ${g.pct >= META_PUNTUALIDAD ? '✅' : '⚠️'}</div>`;
        tooltipTardanzas(row, `<b>${escHtml(g.a)}</b> · ${g.n} colaboradores<br>${g.pct} % puntual<br>${g.pun} puntuales · ${g.tar} tardanzas · ${g.fal} sin marcación`);
        arEl.appendChild(row);
      });
      if (filasArea.length && x0 > 0) arEl.insertAdjacentHTML('beforeend', `<div class="text-[10px] text-slate-400 pl-40">eje desde ${x0} % para ver mejor las diferencias</div>`);

      // Tardanzas por día
      const svg = document.getElementById('tar-dias');
      const porDia = r.dias.map((d, i) => r.filas.filter(f => f.celdas[i].t === 'tar').length);
      const pico = Math.max(...porDia), maxD = Math.max(pico, 4);
      const W = Math.max(360, Math.round(svg.getBoundingClientRect().width) || 560), H = 200, pl = 28, pb = 22, bw = (W - pl) / r.dias.length;
      svg.setAttribute('viewBox', `0 0 ${W} ${H}`);   // ancho real del contenedor: no se estira en pantallas grandes
      let g = '';
      [0, Math.ceil(maxD / 2), maxD].forEach(v => {
        const y = H - pb - v / maxD * (H - pb - 14);
        g += `<line x1="${pl}" x2="${W}" y1="${y}" y2="${y}" stroke="#e2e8f0"/><text x="${pl - 6}" y="${y + 4}" font-size="10" text-anchor="end" fill="#64748b">${v}</text>`;
      });
      r.dias.forEach((d, i) => {
        const v = porDia[i], x = pl + i * bw + 2, h = v / maxD * (H - pb - 14), y = H - pb - h;
        if (v) g += `<rect x="${x}" y="${y}" width="${Math.max(2, bw - 4)}" height="${h}" rx="3" fill="${v === pico && pico > 1 ? '#b45309' : '#f59e0b'}"/>`;
        g += `<rect class="tar-hit" data-i="${i}" x="${pl + i * bw}" y="0" width="${bw}" height="${H - pb}" fill="transparent"/>`;
        if (d.diaMes === 1 || d.diaMes % 5 === 0) g += `<text x="${x + (bw - 4) / 2}" y="${H - 6}" font-size="10" text-anchor="middle" fill="${d.esDomingo ? '#e11d48' : '#64748b'}">${d.diaMes}</text>`;
      });
      if (pico > 1) {
        const ip = porDia.indexOf(pico);
        g += `<text x="${pl + ip * bw + bw / 2}" y="${H - pb - pico / maxD * (H - pb - 14) - 4}" font-size="10" font-weight="700" text-anchor="middle" fill="#334155">pico: ${pico}</text>`;
      }
      svg.innerHTML = g;
      svg.querySelectorAll('.tar-hit').forEach(el => {
        const i = Number(el.dataset.i), d = r.dias[i];
        const quienes = r.filas.filter(f => f.celdas[i].t === 'tar').map(f => `${escHtml(f.e.apellidos)} (${f.celdas[i].m} min)`);
        tooltipTardanzas(el, d.fechaIso > hoy ? `${DIAS_CORTOS[d.dow]} ${fmtFecha(d.fechaIso)} · por venir`
          : `<b>${DIAS_CORTOS[d.dow]} ${fmtFecha(d.fechaIso)}</b><br>${porDia[i]} tardanzas${quienes.length ? '<br>' + quienes.slice(0, 8).join('<br>') + (quienes.length > 8 ? '<br>…' : '') : ''}`);
      });

      // Calendario de calor por colaborador
      const ley = [['Puntual', TAR_COLOR.pun], ['Tardanza 1–5 min', '#fde68a'], ['6–15', '#fbbf24'], ['16–30', '#f59e0b'], ['+30', '#b45309'],
        ['Sin marcación (por validar)', TAR_COLOR.fal], ['Falta validada', TAR_COLOR.falc], ['Justificado', TAR_COLOR.jus], ['Trabajó (acreditado)', TAR_COLOR.acr], ['Vacaciones', TAR_COLOR.vac], ['Feriado', TAR_COLOR.fer], ['Compensado', TAR_COLOR.comp], ['Día libre trabajado', TAR_COLOR.lib], ['Descanso', TAR_COLOR.des]];
      document.getElementById('tar-leyenda').innerHTML = ley.map(([l, c]) => `<span class="flex items-center gap-1"><span class="inline-block w-3.5 h-3.5 rounded border border-slate-200" style="background:${c}"></span>${l}</span>`).join('');
      const heat = document.getElementById('tar-heat');
      heat.innerHTML = `<tr><th class="text-left pr-3 sticky left-0 bg-white">Colaborador</th>${r.dias.map(d => `<th class="font-bold w-[22px] ${d.esDomingo ? 'text-rose-500' : 'text-slate-500'}">${d.diaMes}</th>`).join('')}<th class="pl-3 text-left">Resumen</th><th class="pl-3 text-left">% punt.</th><th class="pl-3 text-left">Racha</th></tr>`;
      const ordenadas = r.filas.slice().sort((a, b) => b.min - a.min || b.fal - a.fal || a.e.apellidos.localeCompare(b.e.apellidos));
      if (!ordenadas.length) heat.insertAdjacentHTML('beforeend', '<tr><td class="p-4 text-slate-400">No hay colaboradores para este filtro.</td></tr>');
      ordenadas.forEach(f => {
        const tr = document.createElement('tr');
        tr.innerHTML = `<td class="pr-3 py-0.5 font-bold whitespace-nowrap sticky left-0 bg-white">${escHtml(f.e.apellidos)}, ${escHtml(f.e.nombres.split(' ')[0])}<div class="text-[10px] font-normal text-slate-400">${escHtml(f.e.area_texto || f.e.nombre_area || '')}</div></td>`;
        f.celdas.forEach(c => {
          const td = document.createElement('td');
          const color = c.t === 'tar' ? colorTardanza(c.m) : TAR_COLOR[c.t];
          td.innerHTML = `<div style="width:20px;height:20px;border-radius:4px;background:${color};${c.t === 'sin' || c.t === 'fut' || c.t === 'pend' ? 'border:1px dashed #cbd5e1' : ''}"></div>`;
          const turno = c.hor ? `${c.hor.codigo} ${fmtHora(c.hor.hora_entrada)}–${fmtHora(c.hor.hora_salida)}` : '';
          const det = c.t === 'tar' ? `⏰ Tardanza ${c.m} min · ingresó ${fmtHora(c.ent)}`
            : c.t === 'pun' ? `✓ Puntual · ingresó ${fmtHora(c.ent)}`
            : c.t === 'lib' ? `Día libre trabajado · ingresó ${fmtHora(c.ent)}` : TAR_ETIQ[c.t];
          tooltipTardanzas(td, `<b>${escHtml(f.e.apellidos)}, ${escHtml(f.e.nombres)}</b><br>${DIAS_CORTOS[c.d.dow]} ${fmtFecha(c.d.fechaIso)}${turno ? ' · turno ' + turno : ''}<br>${det}`);
          tr.appendChild(td);
        });
        tr.insertAdjacentHTML('beforeend', `
          <td class="pl-3 whitespace-nowrap">${f.tar ? `<b class="text-amber-700">${f.tar} tard. · ${f.min} min</b>` : (f.trab ? '<b class="text-emerald-700">Sin tardanzas</b>' : '<span class="text-slate-400">—</span>')}${f.fal ? ` · <b class="text-orange-700">${f.fal} sin marcar</b>` : ''}</td>
          <td class="pl-3 whitespace-nowrap font-bold ${f.pct === null ? 'text-slate-400' : f.pct >= META_PUNTUALIDAD ? 'text-emerald-700' : 'text-amber-700'}">${f.pct === null ? '—' : f.pct + ' %'}</td>
          <td class="pl-3 whitespace-nowrap">${f.racha >= RACHA_FUEGO ? '🔥 ' : ''}${f.racha} días</td>`);
        heat.appendChild(tr);
      });
    }

    function exportarRecordMes() {
      const { anio, mes0 } = mesTardanzas();
      const jef = document.getElementById('tar-jefatura').value || 'TODAS';
      const area = document.getElementById('tar-area').value || 'TODAS';
      const r = calcularRecordMes(anio, mes0, jef, area);
      const cod = c => c.t === 'tar' ? `T${c.m}` : { pun: 'P', fal: 'F', falc: 'FA', jus: 'J', acr: 'A', des: 'D', vac: 'V', fer: 'FE', comp: 'C', lib: 'L', pend: '', sin: '', fut: '' }[c.t];
      const cab = ['Jefatura', 'Area', 'DNI', 'Colaborador', 'Dias trabajados', 'Puntuales', 'Tardanzas', 'Min tardanza', 'Sin marcacion', '% Puntualidad', 'Racha actual',
        ...r.dias.map(d => `${DIAS_CORTOS[d.dow]} ${String(d.diaMes).padStart(2, '0')}/${String(mes0 + 1).padStart(2, '0')}`)];
      const filas = r.filas.slice().sort((a, b) => b.min - a.min).map(f => [f.e.nombre_area, f.e.area_texto || '', f.e.dni, `${f.e.apellidos}, ${f.e.nombres}`,
        f.trab, f.pun, f.tar, f.min, f.fal, f.pct === null ? '' : f.pct, f.racha, ...f.celdas.map(cod)]);
      filas.push([]);
      filas.push(['Leyenda: P = puntual · T<n> = tardanza de n minutos · F = sin marcación (por validar) · FA = falta validada · J = justificado · A = trabajó (acreditado) · D = descanso · V = vacaciones · FE = feriado · C = descanso compensado con saldo · L = día libre trabajado']);
      descargarCSV(`RECORD_TARDANZAS_${anio}_${String(mes0 + 1).padStart(2, '0')}.csv`, cab, filas);
    }

    // ===================== 8. EMERGENCIAS (HU_CronogramaEmergencia) · solo informativo =====================
    // datos = { bloques: [{ titulo, franjas: [{ dia: 0-6 (0=domingo), ini, fin }] (minutos), filas: [{ puesto, nombre, telefonos: [] }] }] }
    let cronogramasEmergencia = [];
    let emergenciasDisponibles = false;
    let emePeriodoSel = 0;             // 0 = el vigente
    function emeSeleccionarPeriodo(valor) { emePeriodoSel = Number(valor) || 0; renderizarEmergencias(); }
    let emeImportacion = [];
    const EME_DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
    const EME_MIN_DIA = 1440;
    const emeEl = id => document.getElementById('eme-' + id);
    const emeFecha = iso => { const [a, m, d] = iso.split('-').map(Number); return new Date(a, m - 1, d); };
    const emeIso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const emeMas = (iso, n) => { const d = emeFecha(iso); d.setDate(d.getDate() + n); return emeIso(d); };
    const emeMayus = s => s.charAt(0).toUpperCase() + s.slice(1);
    const emeTel = t => t.replace(/^(\d{3})(\d{3})(\d{3})$/, '$1 $2 $3');
    const emeHref = t => `tel:${t.length === 9 ? '+51' : ''}${t}`;
    const emeHora = m => {
      if (m === EME_MIN_DIA) return '11:59 p. m.';
      const h = Math.floor(m / 60) % 24;
      return `${h % 12 || 12}:${String(m % 60).padStart(2, '0')} ${h < 12 ? 'a. m.' : 'p. m.'}`;
    };

    async function cargarEmergenciasDesdeDjango(pedido) {
      try {
        const lista = await (pedido || leerTodoDjango('HU_CronogramaEmergencia'));
        cronogramasEmergencia = lista.map(c => {
          let datos = c.datos;
          if (typeof datos === 'string') { try { datos = JSON.parse(datos); } catch (e) { datos = null; } }
          return { ...c, bloques: (datos && Array.isArray(datos.bloques)) ? datos.bloques : [] };
        }).filter(c => c.bloques.length && c.fecha_inicio && c.fecha_fin)
          .sort((a, b) => b.fecha_inicio.localeCompare(a.fecha_inicio) || b.id - a.id);
        emergenciasDisponibles = true;
      } catch (e) {
        emergenciasDisponibles = false;
        console.warn('⚠️ HU_CronogramaEmergencia no disponible.', e);
      }
    }

    // Si dos periodos se cruzan manda el que empieza más tarde (ej. una semana especial dentro del mes)
    const cronogramaDe = iso => cronogramasEmergencia.find(c => iso >= c.fecha_inicio && iso <= c.fecha_fin) || null;

    // Turnos con fecha y hora reales entre dos días; sin "solo" usa el cronograma que rige cada día
    function turnosEmergencia(desdeIso, hastaIso, solo) {
      const out = [];
      for (let iso = desdeIso; iso <= hastaIso; iso = emeMas(iso, 1)) {
        const c = solo ? (iso >= solo.fecha_inicio && iso <= solo.fecha_fin ? solo : null) : cronogramaDe(iso);
        if (!c) continue;
        const dia = emeFecha(iso).getDay();
        c.bloques.forEach(b => b.franjas.forEach((f, k) => {
          if (f.dia !== dia) return;
          const ini = emeFecha(iso); ini.setMinutes(f.ini);
          const fin = emeFecha(iso); fin.setMinutes(f.fin);      // > 1440 = termina al día siguiente
          out.push({ c, b, k, iso, ini, fin });
        }));
      }
      return out.sort((a, b) => a.ini - b.ini);
    }

    function renderizarEmergencias() {
      const sel = emeEl('periodo'), ahora = emeEl('ahora'), cont = emeEl('bloques');
      const hoy = hoyIsoLocal(), vig = cronogramaDe(hoy);
      const aviso = t => { ahora.innerHTML = `<div class="bg-white border border-slate-200 rounded-xl p-6 text-sm text-slate-600">${t}</div>`; };
      sel.classList.toggle('hidden', !cronogramasEmergencia.length);
      cont.innerHTML = ''; ahora.innerHTML = '';
      if (!emergenciasDisponibles) return aviso('No se pudo leer el cronograma de emergencias. Pulsa "Actualizar datos"; si continúa, avisa a Sistemas.');
      if (!cronogramasEmergencia.length) return aviso('Todavía no hay un cronograma publicado.' + (puedeSubirEmergencias() ? ' Usa <b>"2. Subir cronograma"</b> con el Excel del mes.' : ''));
      const c = cronogramasEmergencia.find(x => x.id === emePeriodoSel) || vig || cronogramasEmergencia[0];
      sel.innerHTML = cronogramasEmergencia.map(x => `<option value="${x.id}" ${x.id === c.id ? 'selected' : ''}>${fmtFecha(x.fecha_inicio)} – ${fmtFecha(x.fecha_fin)}${x === vig ? ' (vigente)' : ''}</option>`).join('');

      const ya = new Date();
      const foco = turnosEmergencia(emeMas(hoy, -1), emeMas(hoy, 8)).filter(t => t.fin > ya)[0] || null;
      const tels = (r, cls) => r.telefonos.length
        ? r.telefonos.map(t => `<a href="${emeHref(t)}" class="block whitespace-nowrap font-bold hover:underline ${cls}">📞 ${escHtml(emeTel(t))}</a>`).join('')
        : '<span class="text-slate-400">sin teléfono</span>';
      if (!foco) aviso('⚠️ No hay un cronograma vigente para los próximos días.');
      else {
        const activo = foco.ini <= ya, min = Math.round((foco.ini - ya) / 60000);
        const manana = turnosEmergencia(emeMas(hoy, 1), emeMas(hoy, 1))[0];
        ahora.innerHTML = `<div class="bg-slate-900 text-white rounded-2xl p-5 shadow-lg">
          <div class="flex flex-wrap items-start justify-between gap-3">
            <div>
              <span class="inline-block px-3 py-1 rounded-full text-xs font-extrabold ${activo ? 'bg-emerald-400 text-emerald-950' : 'bg-amber-400 text-amber-950'}">${activo ? '● DE TURNO AHORA' : `PRÓXIMO TURNO · empieza en ${min < 60 ? min + ' min' : 'unas ' + Math.round(min / 60) + ' h'}`}</span>
              <h3 class="text-xl font-bold mt-2 mb-3">${emeMayus(EME_DIAS[foco.ini.getDay()])} ${fmtFecha(foco.iso).slice(0, 5)} · ${emeHora(foco.b.franjas[foco.k].ini)} a ${emeHora(foco.b.franjas[foco.k].fin)}</h3>
            </div>
            ${manana ? `<button onclick="avisarEmergencia(${manana.c.id}, ${manana.c.bloques.indexOf(manana.b)}, ${manana.k}, '${manana.iso}')" class="px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-bold">📲 Enviar aviso de mañana (${EME_DIAS[manana.ini.getDay()]})</button>` : ''}
          </div>
          <div class="grid gap-2.5" style="grid-template-columns:repeat(auto-fit,minmax(205px,1fr))">
            ${foco.b.filas.map(r => `<div class="bg-slate-800 rounded-lg p-3"><div class="text-xs text-slate-300">${escHtml(r.puesto)}</div><div class="font-bold text-sm my-1">${escHtml(r.nombre) || 'sin asignar'}</div><div class="text-sm">${tels(r, 'text-indigo-300')}</div></div>`).join('')}
          </div></div>`;
      }

      // Próxima fecha de cada bloque dentro del periodo elegido (para su aviso)
      const desde = c.fecha_inicio > hoy ? c.fecha_inicio : hoy;
      const enPeriodo = turnosEmergencia(desde, emeMas(desde, 7), c).filter(t => t.fin > ya);
      cont.innerHTML = c.bloques.map((b, i) => {
        const t = enPeriodo.find(x => x.b === b);
        const varios = new Set(b.franjas.map(x => x.dia)).size > 1;
        const horario = b.franjas.map((f, k) => `${varios && (!k || b.franjas[k - 1].dia !== f.dia) ? emeMayus(EME_DIAS[f.dia].slice(0, 3)) + '. ' : ''}${emeHora(f.ini)} – ${emeHora(f.fin)}`).join(' · ');
        return `<article class="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-sm" ${foco && foco.b === b ? 'style="outline:3px solid #fbbf24"' : ''}>
          <div class="px-4 py-2.5 text-white flex items-center justify-between gap-3" style="background:#1f4e79">
            <div><h4 class="font-bold text-sm">${emeMayus([...new Set(b.franjas.map(f => EME_DIAS[f.dia]))].join(' y '))}</h4>
            <div class="text-xs" style="color:#dbeafe">${horario}</div></div>
            ${t ? `<button onclick="avisarEmergencia(${c.id}, ${i}, ${t.k}, '${t.iso}')" title="Preparar el aviso de WhatsApp del ${fmtFecha(t.iso)}" class="shrink-0 px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-bold">WhatsApp</button>` : ''}
          </div>
          <table class="w-full text-xs"><tbody>${b.filas.map(r => `<tr class="border-t border-slate-100 align-top"><td class="px-4 py-2 text-slate-500">${escHtml(r.puesto)}</td><td class="px-2 py-2 font-bold">${escHtml(r.nombre) || '<span class="text-amber-700">sin asignar</span>'}</td><td class="px-3 py-2">${tels(r, 'text-indigo-700')}</td></tr>`).join('')}</tbody></table>
        </article>`;
      }).join('');
    }
    setInterval(() => { if (!document.getElementById('tab-emergencias').classList.contains('hidden')) renderizarEmergencias(); }, 60000);

    // ---------- Aviso de WhatsApp (manual: la persona elige el grupo y envía) ----------
    function textoAvisoEmergencia(b, k, iso) {
      const dia0 = b.franjas[0].dia;
      const primera = emeMas(iso, -((b.franjas[k].dia - dia0 + 7) % 7));
      const lineas = [];
      b.franjas.forEach(f => {
        const horas = `${emeHora(f.ini)} a ${emeHora(f.fin)}`, previa = lineas[lineas.length - 1];
        if (previa && previa.dia === f.dia) previa.txt += ` y ${horas}`;
        else lineas.push({ dia: f.dia, txt: `*${emeMayus(EME_DIAS[f.dia])} ${fmtFecha(emeMas(primera, (f.dia - dia0 + 7) % 7)).slice(0, 5)}* · ${horas}` });
      });
      const noche = b.franjas[0].ini === 0 ? `\n_(noche del ${EME_DIAS[(dia0 + 6) % 7]} al ${EME_DIAS[dia0]})_` : '';
      return `🚨 *TURNO DE EMERGENCIAS*\n${lineas.map(l => l.txt).join('\n')}${noche}\n\n` +
        b.filas.filter(r => r.nombre).map(r => `• ${r.puesto}: *${r.nombre}*${r.telefonos.length ? ' – ' + r.telefonos.map(emeTel).join(' / ') : ''}`).join('\n') +
        '\n\nPor favor, confirmar con 👍';
    }
    function avisarEmergencia(idCron, iBloque, k, iso) {
      const c = cronogramasEmergencia.find(x => x.id === idCron);
      if (!c) return;
      emeEl('texto').value = textoAvisoEmergencia(c.bloques[iBloque], k, iso);
      emeEl('copiar').textContent = 'Copiar mensaje';
      emeEl('dlg-wa').showModal();
    }
    async function copiarAvisoEmergencia() {
      const t = emeEl('texto');
      try { await navigator.clipboard.writeText(t.value); } catch (e) { t.select(); document.execCommand('copy'); }
      emeEl('copiar').textContent = '✔ Copiado';
    }

    // ---------- Lectura del Excel (.xlsx = ZIP con XML; sin librerías externas) ----------
    async function leerXlsx(buffer) {
      const dv = new DataView(buffer), u8 = new Uint8Array(buffer), td = new TextDecoder();
      let p = u8.length - 22;
      while (p >= 0 && dv.getUint32(p, true) !== 0x06054b50) p--;
      if (p < 0) throw new Error('el archivo no es un Excel .xlsx');
      const arch = {};
      let q = dv.getUint32(p + 16, true);
      for (let n = dv.getUint16(p + 10, true); n > 0; n--) {
        const lNom = dv.getUint16(q + 28, true);
        arch[td.decode(u8.subarray(q + 46, q + 46 + lNom))] = { met: dv.getUint16(q + 10, true), tam: dv.getUint32(q + 20, true), pos: dv.getUint32(q + 42, true) };
        q += 46 + lNom + dv.getUint16(q + 30, true) + dv.getUint16(q + 32, true);
      }
      const xml = async nombre => {
        const a = arch[nombre];
        if (!a) return null;
        const ini = a.pos + 30 + dv.getUint16(a.pos + 26, true) + dv.getUint16(a.pos + 28, true);
        const crudo = u8.slice(ini, ini + a.tam);
        const txt = a.met === 0 ? td.decode(crudo) : await new Response(new Blob([crudo]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
        return new DOMParser().parseFromString(txt, 'application/xml');
      };
      const tags = (n, t) => n ? [...n.getElementsByTagNameNS('*', t)] : [];
      const textoT = n => tags(n, 't').map(t => t.textContent).join('');
      const comunes = tags(await xml('xl/sharedStrings.xml'), 'si').map(textoT);
      const rels = {};
      tags(await xml('xl/_rels/workbook.xml.rels'), 'Relationship').forEach(r => { rels[r.getAttribute('Id')] = r.getAttribute('Target'); });
      const hojas = [];
      for (const s of tags(await xml('xl/workbook.xml'), 'sheet')) {
        const destino = rels[s.getAttribute('r:id')] || '';
        const doc = await xml(destino.startsWith('/') ? destino.slice(1) : 'xl/' + destino);
        const filas = tags(doc, 'row').map(r => {
          const out = [];
          tags(r, 'c').forEach(c => {
            const col = (c.getAttribute('r') || 'A').replace(/\d/g, '').split('').reduce((a, l) => a * 26 + l.charCodeAt(0) - 64, 0) - 1;
            const v = tags(c, 'v')[0], tipo = c.getAttribute('t');
            out[col] = (tipo === 'inlineStr' ? textoT(c) : !v ? '' : tipo === 's' ? (comunes[Number(v.textContent)] || '') : v.textContent).replace(/\s+/g, ' ').trim();
          });
          return Array.from(out, x => x || '');
        });
        hojas.push({ nombre: s.getAttribute('name') || '', filas });
      }
      return hojas;
    }

    // "SABADO 10:00 PM – 11:59 PM y DOMINGO - 00:00 AM - 08:00 AM y 05:00 PM – 11:59 PM" → franjas
    function franjasDeTitulo(titulo) {
      const t = normTxt(titulo).replace(/([AP])\.\s*M\.?/g, '$1M');
      if (!/^(LUNES|MARTES|MIERCOLES|JUEVES|VIERNES|SABADO|DOMINGO)\b/.test(t)) return null;
      const DIAS = ['DOMINGO', 'LUNES', 'MARTES', 'MIERCOLES', 'JUEVES', 'VIERNES', 'SABADO'];
      const min = (h, m, ap) => { h = Number(h); if (ap === 'PM' && h < 12) h += 12; if (ap === 'AM' && h === 12) h = 0; return h * 60 + Number(m); };
      const franjas = []; let enEspera = [];
      t.split(/\b(?=(?:LUNES|MARTES|MIERCOLES|JUEVES|VIERNES|SABADO|DOMINGO)\b)/).forEach(p => {
        const dia = DIAS.findIndex(d => p.startsWith(d));
        if (dia < 0) return;
        const rangos = [...p.matchAll(/(\d{1,2}):(\d{2})\s*([AP]M)?\s*(?:-|–|—|\bA\b)\s*(\d{1,2}):(\d{2})\s*([AP]M)?/g)].map(m => {
          const ini = min(m[1], m[2], m[3]); let fin = min(m[4], m[5], m[6]);
          if (fin === EME_MIN_DIA - 1) fin = EME_MIN_DIA;
          if (fin <= ini) fin += EME_MIN_DIA;
          return { ini, fin };
        });
        enEspera.push(dia);
        if (!rangos.length) return;                     // "LUNES Y MARTES - 00:00 ...": comparten horario
        enEspera.forEach(d => rangos.forEach(r => franjas.push({ dia: d, ...r })));
        enEspera = [];
      });
      return franjas;
    }

    function telefonosDe(celdas) {
      const out = [];
      celdas.filter(Boolean).forEach(v => {
        const dig = v.replace(/\+\s*51/g, ' ').replace(/\D/g, '');
        const lista = dig.length && dig.length % 9 === 0 ? dig.match(/\d{9}/g) : v.split(/[\/;,]|\s-\s/).map(x => x.replace(/\D/g, '')).filter(Boolean);
        lista.forEach(t => { if (!out.includes(t)) out.push(t); });
      });
      return out;
    }

    // Lee una hoja con el formato "ANEXO 1" (el de siempre o el que descarga la app)
    function interpretarHojaEmergencias(hoja) {
      const bloques = [], avisos = [];
      let b = null, col = { p: 0, n: 1, t: 2 }, inicio = '', fin = '';
      hoja.filas.forEach(f => {
        const iPri = f.findIndex(Boolean);
        if (iPri < 0) return;
        if (!b && !inicio) {
          const fs = [...f.join(' ').matchAll(/(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})/g)].map(m => `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`);
          if (fs.length >= 2) { [inicio, fin] = fs; return; }
        }
        const franjas = franjasDeTitulo(f[iPri]);
        if (franjas) {
          b = { titulo: f[iPri], franjas, filas: [] };
          if (franjas.length) bloques.push(b); else avisos.push(`No entiendo el horario de "${f[iPri]}". Ese bloque no se publicará.`);
          return;
        }
        const iP = f.findIndex(x => normTxt(x) === 'PUESTO');
        if (iP >= 0) {
          const iN = f.findIndex(x => /^NOMBRE/.test(normTxt(x))), iT = f.findIndex(x => /^(CONTACTO|TELEFONO|CELULAR)/.test(normTxt(x)));
          col = { p: iP, n: iN < 0 ? iP + 1 : iN, t: iT < 0 ? iP + 2 : iT };
          return;
        }
        if (b && f[col.p]) b.filas.push({ puesto: f[col.p], nombre: f[col.n] || '', telefonos: telefonosDe(f.slice(col.t)) });
      });
      bloques.forEach(x => {
        const donde = emeMayus([...new Set(x.franjas.map(f => EME_DIAS[f.dia]))].join(' y '));
        x.filas.forEach((r, i) => {
          if (!r.nombre) { avisos.push(`${donde}: "${r.puesto}" no tiene nombre.`); return; }
          if (!r.telefonos.length) avisos.push(`${donde}: ${r.nombre} no tiene teléfono.`);
          r.telefonos.forEach(t => {
            if (t.length !== 9) avisos.push(`${donde}: el teléfono ${t} de ${r.nombre} no tiene 9 dígitos.`);
            const otro = x.filas.slice(0, i).find(o => o.nombre && normTxt(o.nombre) !== normTxt(r.nombre) && o.telefonos.includes(t));
            if (otro) avisos.push(`${donde}: ${otro.nombre} y ${r.nombre} tienen el mismo teléfono (${emeTel(t)}).`);
          });
        });
      });
      const conDia = new Set(bloques.flatMap(x => x.franjas.map(y => y.dia)));
      const faltan = [1, 2, 3, 4, 5, 6, 0].filter(d => !conDia.has(d));
      if (faltan.length) avisos.push(`No hay turno para: ${faltan.map(d => EME_DIAS[d]).join(', ')}.`);
      if (!inicio) avisos.push('No encontré las fechas del cronograma. Complétalas arriba.');
      return { hoja: hoja.nombre, inicio, fin, bloques, avisos };
    }

    async function importarEmergencias(ev) {
      const archivo = ev.target.files && ev.target.files[0];
      if (!archivo || !puedeSubirEmergencias()) return;
      try {
        emeImportacion = (await leerXlsx(await archivo.arrayBuffer())).map(interpretarHojaEmergencias).filter(h => h.bloques.length);
      } catch (e) {
        alert(`⚠️ No se pudo leer "${archivo.name}". Debe ser un Excel .xlsx sin contraseña.\n\nDetalle: ${e.message}`);
        return;
      } finally { ev.target.value = ''; }
      if (!emeImportacion.length) { alert('⚠️ No encontré turnos en el archivo. Usa el formato del botón "1. Descargar formato".'); return; }
      const hoy = hoyIsoLocal();
      emeEl('imp-lista').innerHTML = emeImportacion.map((h, i) => `
        <div class="border border-slate-200 rounded-xl p-3">
          <div class="flex flex-wrap items-center gap-3 text-xs">
            <label class="font-bold text-sm flex items-center gap-2"><input type="checkbox" id="eme-imp-ok-${i}" ${!h.fin || h.fin >= hoy || emeImportacion.length === 1 ? 'checked' : ''}> Hoja "${escHtml(h.hoja)}"</label>
            <label>Del <input type="date" id="eme-imp-ini-${i}" value="${h.inicio}" class="border border-slate-300 rounded px-2 py-1"></label>
            <label>al <input type="date" id="eme-imp-fin-${i}" value="${h.fin}" class="border border-slate-300 rounded px-2 py-1"></label>
            <span class="text-slate-500">${h.bloques.length} bloques · ${h.bloques.reduce((a, b) => a + b.filas.filter(r => r.nombre).length, 0)} asignaciones${h.fin && h.fin < hoy ? ' · periodo ya terminado' : ''}</span>
          </div>
          ${cronogramasEmergencia.some(c => c.fecha_inicio === h.inicio) ? `<p class="mt-2 text-xs font-bold text-indigo-700">Reemplazará al cronograma ya publicado que empieza el ${fmtFecha(h.inicio)}.</p>` : ''}
          ${h.avisos.length ? `<div class="mt-2 p-2 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900"><b>⚠️ Revisa (puedes publicar igual):</b><ul class="list-disc ml-5">${h.avisos.map(a => `<li>${escHtml(a)}</li>`).join('')}</ul></div>` : '<p class="mt-2 text-xs text-emerald-700 font-bold">✔ Sin observaciones</p>'}
        </div>`).join('');
      emeEl('dlg-imp').showModal();
    }

    async function publicarEmergencias() {
      const lista = emeImportacion.map((h, i) => ({ h, ok: emeEl(`imp-ok-${i}`).checked, ini: emeEl(`imp-ini-${i}`).value, fin: emeEl(`imp-fin-${i}`).value })).filter(x => x.ok);
      if (!lista.length) { alert('Marca al menos un periodo.'); return; }
      const malo = lista.find(x => !x.ini || !x.fin || x.fin < x.ini);
      if (malo) { alert(`⚠️ Revisa las fechas de la hoja "${malo.h.hoja}".`); return; }
      if (new Set(lista.map(x => x.ini)).size < lista.length) { alert('⚠️ Hay dos hojas con la misma fecha de inicio. Marca solo una.'); return; }
      const btn = emeEl('publicar');
      btn.disabled = true; btn.textContent = 'Publicando…';
      let hechos = 0, error = '';
      try {
        for (const x of lista) {
          const previo = cronogramasEmergencia.find(c => c.fecha_inicio === x.ini);
          const res = await fetch(`${API_URL}/HU_CronogramaEmergencia/${previo ? previo.id + '/' : ''}?format=json`, {
            method: previo ? 'PATCH' : 'POST', headers: headersAuth(),
            body: JSON.stringify({ titulo: `Cronograma de emergencias ${fmtFecha(x.ini)} al ${fmtFecha(x.fin)}`, fecha_inicio: x.ini, fecha_fin: x.fin, datos: { bloques: x.h.bloques } })
          });
          if (!res.ok) throw new Error(res.status === 403 ? 'tu usuario no tiene permiso en Django para publicar cronogramas' : `HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
          hechos++;
        }
      } catch (e) { error = e.message; }
      btn.disabled = false; btn.textContent = 'Publicar';
      await cargarEmergenciasDesdeDjango();
      emePeriodoSel = 0;
      renderizarEmergencias();
      if (error) { alert(`⚠️ Se publicaron ${hechos} de ${lista.length}. No se pudo continuar: ${error}`); return; }
      emeEl('dlg-imp').close();
      alert(`✅ ${hechos === 1 ? 'Cronograma publicado' : hechos + ' cronogramas publicados'}.`);
    }

    // ---------- Formato Excel (.xlsx) con el diseño del ANEXO 1 ----------
    function crearZip(archivos) {
      const te = new TextEncoder(), partes = [], central = []; let pos = 0;
      const crc = u => { let c = ~0; for (let i = 0; i < u.length; i++) { c ^= u[i]; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xEDB88320 & -(c & 1)); } return ~c >>> 0; };
      const cab = (firma, campos) => {
        const b = new DataView(new ArrayBuffer(campos.reduce((a, [t]) => a + t, 4))); let o = 4;
        b.setUint32(0, firma, true);
        campos.forEach(([t, v]) => { if (t === 4) b.setUint32(o, v, true); else b.setUint16(o, v, true); o += t; });
        return new Uint8Array(b.buffer);
      };
      archivos.forEach(([nombre, txt]) => {
        const n = te.encode(nombre), d = te.encode(txt);
        const comun = [[2, 20], [2, 0x800], [2, 0], [2, 0], [2, 0x21], [4, crc(d)], [4, d.length], [4, d.length], [2, n.length], [2, 0]];
        central.push(cab(0x02014b50, [[2, 20], ...comun, [2, 0], [2, 0], [2, 0], [4, 0], [4, pos]]), n);
        const l = cab(0x04034b50, comun);
        partes.push(l, n, d); pos += l.length + n.length + d.length;
      });
      const tam = central.reduce((a, x) => a + x.length, 0);
      return new Blob([...partes, ...central, cab(0x06054b50, [[2, 0], [2, 0], [2, archivos.length], [2, archivos.length], [4, tam], [4, pos], [2, 0]])], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    }

    function formatoEmergencias() {
      const ult = cronogramasEmergencia.reduce((a, b) => !a || b.fecha_fin > a.fecha_fin ? b : a, null);
      // Siguiente periodo: desde el día después del último hasta el domingo que cierra el mes
      const hoy = hoyIsoLocal();
      const ini = ult && ult.fecha_fin >= hoy ? emeMas(ult.fecha_fin, 1) : emeMas(hoy, -((emeFecha(hoy).getDay() + 6) % 7));
      const ref = emeFecha(emeMas(ini, 6));
      let fin = emeIso(new Date(ref.getFullYear(), ref.getMonth() + 1, 0));
      fin = emeMas(fin, (7 - emeFecha(fin).getDay()) % 7);
      const puestos = ['Asistente de Atenciones', 'Jefe / Supervisor', 'Gerente de Operaciones', 'Planner de Distribución', 'Asistente de Almacén Principal', 'Asistente de Almacén Anexo/Inst./Equipos', 'Seguridad Caminitos'];
      const vacio = titulo => ({ titulo, filas: puestos.map(puesto => ({ puesto, nombre: '', telefonos: [] })) });
      const bloques = ult ? ult.bloques : [...['LUNES', 'MARTES', 'MIERCOLES', 'JUEVES', 'VIERNES', 'SABADO'].map(d => vacio(`${d} - 00:00 AM - 06:00 AM`)), vacio('SABADO 10:00 PM – 11:59 PM y DOMINGO - 00:00 AM - 08:00 AM y 05:00 PM – 11:59 PM')];

      const filas = [], unir = []; let n = 0;
      const fila = (celdas, est) => { n++; filas.push(`<row r="${n}" ht="18" customHeight="1">${celdas.map((t, i) => `<c r="${'ABCD'[i]}${n}" s="${est}" t="inlineStr"><is><t xml:space="preserve">${escHtml(t)}</t></is></c>`).join('')}</row>`); };
      const titulo = (t, est) => { fila([t, '', '', ''], est); unir.push(`A${n}:D${n}`); };
      titulo('ANEXO 1', 1);
      titulo('CRONOGRAMA MENSUAL Y DIRECTORIO DE EMERGENCIAS', 2);
      titulo(`Cronograma del ${fmtFecha(ini)} al ${fmtFecha(fin)}`, 2);
      bloques.forEach(b => {
        n++;
        titulo(b.titulo, 3);
        fila(['PUESTO', 'NOMBRES', 'CONTACTO 1', 'CONTACTO 2'], 3);
        b.filas.forEach(r => fila([r.puesto, r.nombre, emeTel(r.telefonos[0] || ''), r.telefonos.slice(1).map(emeTel).join(' - ')], 4));
      });
      const ayuda = ['CÓMO LLENAR ESTE FORMATO', '1. Cambia las fechas de la fila 3 de la hoja "Cronograma" (día/mes/año).',
        '2. Completa o cambia los nombres y los teléfonos. Cada teléfono va con 9 dígitos; si hay dos, usa CONTACTO 2.',
        '3. Puedes agregar o quitar filas de puestos dentro de cada bloque.',
        '4. Puedes cambiar el horario del título azul, escrito igual que el original. Ejemplo: LUNES - 00:00 AM - 06:00 AM',
        '5. El turno de las 00:00 AM es la madrugada de ese día. Ejemplo: MIERCOLES 00:00 AM es la noche del martes al miércoles.',
        '6. Para varios periodos (por ejemplo, uno por semana), copia la hoja "Cronograma" y cambia sus fechas.',
        '7. Guarda como Excel (.xlsx) y súbelo en la pestaña 8 con el botón "2. Subir cronograma".'];
      const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main', REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
      const PKG = 'http://schemas.openxmlformats.org/package/2006', CT = 'application/vnd.openxmlformats-officedocument.spreadsheetml';
      const X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
      const lado = l => `<${l} style="thin"><color auto="1"/></${l}>`;
      const relleno = c => `<fill><patternFill patternType="solid"><fgColor rgb="FF${c}"/><bgColor indexed="64"/></patternFill></fill>`;
      const xf = (f, r, b, num) => `<xf numFmtId="${num || 0}" fontId="${f}" fillId="${r}" borderId="${b}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>`;
      const blob = crearZip([
        ['[Content_Types].xml', `${X}<Types xmlns="${PKG}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${CT}.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="${CT}.worksheet+xml"/><Override PartName="/xl/worksheets/sheet2.xml" ContentType="${CT}.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="${CT}.styles+xml"/></Types>`],
        ['_rels/.rels', `${X}<Relationships xmlns="${PKG}/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
        ['xl/workbook.xml', `${X}<workbook xmlns="${NS}" xmlns:r="${REL}"><sheets><sheet name="Cronograma" sheetId="1" r:id="rId1"/><sheet name="Instrucciones" sheetId="2" r:id="rId2"/></sheets></workbook>`],
        ['xl/_rels/workbook.xml.rels', `${X}<Relationships xmlns="${PKG}/relationships"><Relationship Id="rId1" Type="${REL}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${REL}/worksheet" Target="worksheets/sheet2.xml"/><Relationship Id="rId3" Type="${REL}/styles" Target="styles.xml"/></Relationships>`],
        ['xl/styles.xml', `${X}<styleSheet xmlns="${NS}"><fonts count="3"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts><fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>${relleno('FFFF00')}${relleno('1F4E79')}</fills><borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border>${['left', 'right', 'top', 'bottom'].map(lado).join('')}<diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="5"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>${xf(1, 2, 0)}${xf(1, 0, 0)}${xf(2, 3, 1)}${xf(0, 0, 1, 49)}</cellXfs></styleSheet>`],
        ['xl/worksheets/sheet1.xml', `${X}<worksheet xmlns="${NS}"><cols><col min="1" max="1" width="44" customWidth="1"/><col min="2" max="2" width="26" customWidth="1"/><col min="3" max="4" width="18" customWidth="1"/></cols><sheetData>${filas.join('')}</sheetData><mergeCells count="${unir.length}">${unir.map(r => `<mergeCell ref="${r}"/>`).join('')}</mergeCells></worksheet>`],
        ['xl/worksheets/sheet2.xml', `${X}<worksheet xmlns="${NS}"><cols><col min="1" max="1" width="115" customWidth="1"/></cols><sheetData>${ayuda.map((t, i) => `<row r="${i + 1}"><c r="A${i + 1}" t="inlineStr"><is><t>${escHtml(t)}</t></is></c></row>`).join('')}</sheetData></worksheet>`]
      ]);
      return { blob, nombre: `CRONOGRAMA_EMERGENCIAS_${ini}_al_${fin}.xlsx` };
    }
    function descargarFormatoEmergencias() {
      const { blob, nombre } = formatoEmergencias();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = nombre;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    }

    // ===================== 6. POR VALIDAR (HU_ValidacionJornada · RIT arts. 19 y 23) =====================
    const UMBRAL_VALIDACION = 15;      // minutos de permanencia después de la salida para pedir validación al jefe
    let mapaValidaciones = {};         // `${empId}_${fecha}_${tipo}` → registro de Django
    let validacionesDisponibles = false;
    let casosValidacionActuales = [];
    const claveVal = (empId, fecha, tipo) => `${empId}_${fecha}_${tipo}`;
    const validacionDe = (empId, fecha, tipo) => mapaValidaciones[claveVal(empId, fecha, tipo)] || null;
    const ETIQ_DECISION = {
      PENDIENTE: 'Pendiente', APROBADO: 'Aprobado', PARCIAL: 'Aprobado parcial', RECHAZADO: 'Rechazado',
      FALTA: 'Falta', JUSTIFICADO: 'Justificado', TRABAJO_ACREDITADO: 'Trabajó (acreditado)'
    };
    // La misma decisión se lee distinto según el tipo de caso
    const ETIQ_POR_TIPO = {
      SIN_MARCACION: { APROBADO: 'Compensó con saldo' },
      SALIDA_ANTICIPADA: { APROBADO: 'Compensó con saldo', JUSTIFICADO: 'Con permiso', RECHAZADO: 'Sin permiso, se descuenta', TRABAJO_ACREDITADO: 'Olvidó marcar salida' },
      SIN_SALIDA: { TRABAJO_ACREDITADO: 'Horas acreditadas', RECHAZADO: 'No acreditado' }
    };
    const etiqDecision = (tipo, d) => (ETIQ_POR_TIPO[tipo] || {})[d] || ETIQ_DECISION[d] || d;
    const TIPOS_SUMAN = ['SOBRETIEMPO', 'INGRESO_ANTICIPADO'];            // se aprueban en minutos
    // Tipos que acepta HU_ValidacionJornada en Django; los nuevos aparecen solos cuando el backend los habilita
    let tiposValidacion = new Set(['SOBRETIEMPO', 'SIN_MARCACION']);
    const CLASE_DECISION = {
      PENDIENTE: 'bg-amber-100 text-amber-800', APROBADO: 'bg-emerald-100 text-emerald-800', PARCIAL: 'bg-teal-100 text-teal-800',
      RECHAZADO: 'bg-slate-200 text-slate-700', FALTA: 'bg-rose-100 text-rose-800', JUSTIFICADO: 'bg-indigo-100 text-indigo-800',
      TRABAJO_ACREDITADO: 'bg-emerald-100 text-emerald-800'
    };

    // Tipos de validación que acepta Django (se guardan con los catálogos)
    async function leerTiposValidacion(forzar = false) {
      let tipos = forzar ? null : leerDeCache('tipos_validacion');
      if (!tipos) {
        const res = await fetch(`${API_URL}/HU_ValidacionJornada/?format=json`, { method: 'OPTIONS', headers: headersAuth() });
        if (!res.ok) throw new Error(`tipos de validación: HTTP ${res.status}`);
        const ops = (((await res.json()).actions || {}).POST || {}).tipo;
        tipos = ((ops && ops.choices) || []).map(c => c.value);
        guardarEnCache('tipos_validacion', tipos);
      }
      if (tipos.length) tiposValidacion = new Set(tipos);
    }

    async function cargarValidacionesDesdeDjango(pedido) {
      try {
        const lista = await (pedido || leerTodoDjango('HU_ValidacionJornada'));
        const mapa = {};
        lista.forEach(v => { const emp = idDe(v.empleado); if (emp && v.fecha && v.tipo) mapa[claveVal(emp, v.fecha, v.tipo)] = { ...v, empleado: emp }; });
        mapaValidaciones = mapa;
        validacionesDisponibles = true;
        try { await leerTiposValidacion(); } catch (e) { /* sin metadatos: quedan los dos tipos originales */ }
      } catch (e) {
        validacionesDisponibles = false;
        console.warn('⚠️ HU_ValidacionJornada no disponible (¿permiso del grupo Huellero?).', e);
      }
    }

    // Día con turno sin marcación: el estado depende de lo que validó la jefatura
    function aplicarValidacionSinMarcacion(a) {
      const v = validacionDe(a.empleado, a.fecha, 'SIN_MARCACION');
      a._valSM = v;
      a.estado = 'FALTA';
      if (!v) { if (feriadoDe(a.fecha) && !a._obs2m && !a.hora_salida) a.estado = 'FERIADO'; return a; }
      if (v.decision === 'JUSTIFICADO') a.estado = 'JUSTIFICADO';
      else if (v.decision === 'APROBADO') a.estado = 'COMPENSADO';   // descanso a cuenta de su saldo
      else if (v.decision === 'TRABAJO_ACREDITADO') {
        a.estado = 'TRABAJO ACREDITADO';
        a.horas_trabajadas = ((Number(v.minutos_aprobados) || 0) / 60).toFixed(2);
      }
      return a;
    }

    // Casos del mes: sobretiempo (permanencia ≥ UMBRAL_VALIDACION o día libre trabajado), ingreso / salida anticipados,
    // falta de marca de salida y días sin marcación. Solo los tipos que Django acepta (salvo incluirNoHabilitados).
    function casosValidacion(anio, mes0, jef, area, incluirNoHabilitados) {
      const pref = `${anio}-${String(mes0 + 1).padStart(2, '0')}-`;
      const visibles = new Set(empleados.filter(e =>
        (jef === 'TODAS' || e.nombre_area === jef) && (area === 'TODAS' || (e.area_texto || SIN_AREA) === area) &&
        (filtroRazonActual === 'TODAS' || obtenerRazonEmp(e.id) === filtroRazonActual) &&
        (filtroSedeActual === 'TODAS' || (e.nombre_oficina || 'Caminitos') === filtroSedeActual)).map(e => e.id));
      const casos = [];
      asistencias.forEach(a => {
        if (!a.fecha || !a.fecha.startsWith(pref) || !visibles.has(a.empleado)) return;
        if ((a.minutos_extra_salida || 0) >= UMBRAL_VALIDACION) {
          casos.push({ tipo: 'SOBRETIEMPO', empId: a.empleado, fecha: a.fecha, minutos: a.minutos_extra_salida, a, hor: a._turno,
            val: validacionDe(a.empleado, a.fecha, 'SOBRETIEMPO') });
        }
        const caso = (tipo, minutos, val) => casos.push({ tipo, empId: a.empleado, fecha: a.fecha, minutos, a, hor: a._turno, val });
        if (a.anticipado_min) caso('INGRESO_ANTICIPADO', a.anticipado_min, a._valIA);
        if (a.salida_ant_min) caso('SALIDA_ANTICIPADA', a.salida_ant_min, a._valSA);
        if (a._faltaSalida) caso('SIN_SALIDA', 0, a._valSS);
      });
      calcularRecordMes(anio, mes0, jef, area).filas.forEach(f => {
        if (!visibles.has(f.e.id)) return;
        f.celdas.forEach(c => {
          if (!['fal', 'falc', 'jus', 'acr', 'comp'].includes(c.t)) return;
          const a = asistencias.find(x => x.empleado === f.e.id && x.fecha === c.d.fechaIso);
          casos.push({ tipo: 'SIN_MARCACION', empId: f.e.id, fecha: c.d.fechaIso, minutos: 0, a, hor: c.hor,
            val: validacionDe(f.e.id, c.d.fechaIso, 'SIN_MARCACION') });
        });
      });
      casos.forEach(c => { c.emp = empleados.find(e => e.id === c.empId) || {}; c.pendiente = !c.val || c.val.decision === 'PENDIENTE'; });
      return casos.filter(c => incluirNoHabilitados || tiposValidacion.has(c.tipo)).sort((x, y) => y.fecha.localeCompare(x.fecha) || (x.emp.apellidos || '').localeCompare(y.emp.apellidos || ''));
    }

    function actualizarBadgeValidar() {
      const b = document.getElementById('badge-por-validar');
      if (!b) return;
      if (!validacionesDisponibles) { b.classList.add('hidden'); return; }
      const hoy = hoyIsoLocal();
      const [y, m] = hoy.split('-').map(Number);
      let n = casosValidacion(y, m - 1, 'TODAS', 'TODAS').filter(c => c.pendiente).length;
      if (hoy.slice(8) <= '05') {   // primeros días del mes: también cuenta lo pendiente del mes anterior (cierre de planilla)
        n += casosValidacion(m === 1 ? y - 1 : y, m === 1 ? 11 : m - 2, 'TODAS', 'TODAS').filter(c => c.pendiente).length;
      }
      b.textContent = n;
      b.classList.toggle('hidden', !n);
    }

    function mesValidar() {
      const inp = document.getElementById('val-mes');
      if (inp && !inp.value) inp.value = hoyIsoLocal().slice(0, 7);
      const [anio, mes] = ((inp && inp.value) || hoyIsoLocal().slice(0, 7)).split('-').map(Number);
      return { anio, mes0: mes - 1 };
    }

    async function cambiarMesValidar() {
      const { anio } = mesValidar();
      if (!aniosAsignacionCargados.has(anio)) await cargarAsignacionesDesdeDjango(anio);
      renderizarValidaciones();
    }

    function irAValidar(fecha) {
      document.getElementById('val-mes').value = String(fecha).slice(0, 7);
      document.getElementById('val-tipo').value = 'TODOS';
      document.getElementById('val-estado').value = 'PENDIENTES';
      cambiarTab('validar');
    }

    function poblarFiltrosValidar() {
      const selJ = document.getElementById('val-jefatura'), selA = document.getElementById('val-area');
      const jefs = jefaturasVisibles();
      const valJ = selJ.value;
      selJ.innerHTML = (sesion && sesion.esAdmin ? `<option value="TODAS">🏢 Todas las jefaturas (${jefs.length})</option>` : '') +
        jefs.map(j => `<option value="${escHtml(j)}">${escHtml(j)}</option>`).join('');
      selJ.value = jefs.includes(valJ) || valJ === 'TODAS' ? valJ : (selJ.options[0] ? selJ.options[0].value : '');
      const jef = selJ.value;
      const areas = [...new Set(empleados.filter(e => jef === 'TODAS' || e.nombre_area === jef).map(e => e.area_texto).filter(Boolean))].sort();
      const valA = selA.value;
      selA.innerHTML = `<option value="TODAS">Todas las áreas (${areas.length})</option>` + areas.map(a => `<option value="${escHtml(a)}">${escHtml(a)}</option>`).join('');
      selA.value = areas.includes(valA) ? valA : 'TODAS';
    }

    function renderizarValidaciones() {
      const cont = document.getElementById('val-tabla');
      if (!cont) return;
      poblarFiltrosValidar();
      if (!validacionesDisponibles) {
        document.getElementById('val-resumen').innerHTML = '';
        cont.innerHTML = `<div class="p-6 text-center text-sm text-rose-700 font-bold">⚠️ No se pudo leer la tabla HU_ValidacionJornada. Verifica que tu usuario esté en el grupo "Huellero" con permisos sobre esa tabla y presiona "Actualizar datos".</div>`;
        return;
      }
      const { anio, mes0 } = mesValidar();
      const jef = document.getElementById('val-jefatura').value || 'TODAS';
      const area = document.getElementById('val-area').value || 'TODAS';
      const tipo = document.getElementById('val-tipo').value;
      const est = document.getElementById('val-estado').value;
      const hayNuevos = tiposValidacion.has('INGRESO_ANTICIPADO') && tiposValidacion.has('SALIDA_ANTICIPADA') && tiposValidacion.has('SIN_SALIDA');
      document.querySelectorAll('.val-nuevos').forEach(x => x.classList.toggle('hidden', !hayNuevos));
      const todos = casosValidacion(anio, mes0, jef, area);
      const casos = todos.filter(c => (tipo === 'TODOS' || c.tipo === tipo) && (est === 'TODOS' || (est === 'PENDIENTES') === c.pendiente));
      casosValidacionActuales = casos;

      const pendST = todos.filter(c => c.pendiente && c.tipo === 'SOBRETIEMPO');
      const pendSM = todos.filter(c => c.pendiente && c.tipo === 'SIN_MARCACION');
      const aprobMin = todos.filter(c => TIPOS_SUMAN.includes(c.tipo)).reduce((s, c) => s + minutosAprobados(c.val), 0);
      const detectados = hayNuevos ? [] : casosValidacion(anio, mes0, jef, area, true);
      document.getElementById('val-resumen').innerHTML = `
        <span class="px-2.5 py-1 rounded-lg bg-amber-100 text-amber-900 font-extrabold">⏰ ${pendST.length} sobretiempos por validar (${fmtHM(pendST.reduce((s, c) => s + c.minutos, 0))} h)</span>
        <span class="px-2.5 py-1 rounded-lg bg-orange-100 text-orange-900 font-extrabold">⚠️ ${pendSM.length} días sin marcación por validar</span>
        <span class="px-2.5 py-1 rounded-lg bg-emerald-100 text-emerald-800 font-bold">✅ ${fmtHM(aprobMin)} h aprobadas en el mes</span>`
        + [['INGRESO_ANTICIPADO', '🌅', 'ingresos anticipados'], ['SALIDA_ANTICIPADA', '🚪', 'salidas anticipadas'], ['SIN_SALIDA', '❓', 'sin marca de salida']].map(([t, ic, txt]) => {
          if (tiposValidacion.has(t)) return `<span class="px-2.5 py-1 rounded-lg bg-sky-100 text-sky-900 font-extrabold">${ic} ${todos.filter(c => c.pendiente && c.tipo === t).length} ${txt} por validar</span>`;
          if (!sesion || !sesion.esAdmin) return '';
          return `<span class="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-600" title="Se podrá validar cuando se habilite este tipo en el servidor">${ic} ${detectados.filter(c => c.tipo === t).length} ${txt} (aún no se valida)</span>`;
        }).join('');

      if (!casos.length) {
        cont.innerHTML = `<div class="p-6 text-center text-xs text-slate-500">${est === 'PENDIENTES' ? '🎉 No hay nada pendiente de validar con este filtro.' : 'No hay casos con este filtro.'}</div>`;
        return;
      }
      const btn = (i, acc, txt, cls) => `<button onclick="accionValidacion(${i}, '${acc}')" class="px-2 py-1 rounded font-bold text-[11px] ${cls}">${txt}</button>`;
      cont.innerHTML = `
        <table class="w-full text-xs">
          <thead class="bg-slate-900 text-white">
            <tr>
              <th class="px-2 py-2 w-8"><input type="checkbox" onchange="document.querySelectorAll('.val-chk').forEach(x => x.checked = this.checked)" title="Seleccionar todos los que se pueden aprobar"></th>
              <th class="px-2 py-2 text-left">Fecha</th>
              <th class="px-2 py-2 text-left">Colaborador</th>
              <th class="px-2 py-2 text-left">Turno</th>
              <th class="px-2 py-2 text-center">Marcas</th>
              <th class="px-2 py-2 text-left">Caso</th>
              <th class="px-2 py-2 text-left">Validación</th>
              <th class="px-2 py-2 text-left">Acción</th>
            </tr>
          </thead>
          <tbody>
            ${casos.map((c, i) => {
              const d = infoDiaDesdeFecha(c.fecha);
              const dow = DIAS_CORTOS[new Date(`${c.fecha}T12:00:00`).getDay()];
              const turno = c.hor ? `<span class="px-1.5 py-0.5 rounded bg-slate-800 text-white font-mono font-bold">${c.hor.codigo}</span> ${fmtHora(c.hor.hora_entrada)}–${fmtHora(c.hor.hora_salida)}` : '<span class="text-slate-400">Sin turno (descanso)</span>';
              const marcas = c.a ? `${fmtHora(c.a.hora_entrada)} · ${fmtHora(c.a.hora_salida)}` : '--:-- · --:--';
              const caso = c.tipo === 'INGRESO_ANTICIPADO' ? `<span class="font-bold text-sky-800">🌅 Ingresó ${fmtHM(c.minutos)} h antes</span>`
                : c.tipo === 'SALIDA_ANTICIPADA' ? `<span class="font-bold text-rose-800">🚪 Salió ${fmtHM(c.minutos)} h antes</span>`
                : c.tipo === 'SIN_SALIDA' ? `<span class="font-bold text-orange-800">❓ Falta marca de salida</span>${c.a && c.a._obs2m ? `<div class="text-[10px] text-slate-500">${escHtml(c.a._obs2m)}</div>` : ''}`
                : c.tipo === 'SIN_MARCACION'
                ? `<span class="font-bold text-orange-800">⚠️ Sin marcación</span>${c.a && c.a._obs2m ? `<div class="text-[10px] text-slate-500">${escHtml(c.a._obs2m)}</div>` : ''}`
                : (c.hor ? `<span class="font-bold text-amber-800">⏰ +${fmtHM(c.minutos)} h después de la salida</span>` : `<span class="font-bold text-indigo-800">🌙 Día libre trabajado: ${fmtHM(c.minutos)} h</span>`);
              const v = c.val;
              const estado = v
                ? `<span class="px-2 py-0.5 rounded-full font-bold ${CLASE_DECISION[v.decision] || ''}">${etiqDecision(c.tipo, v.decision)}${v.decision === 'PARCIAL' || v.decision === 'APROBADO' || v.decision === 'TRABAJO_ACREDITADO' ? ' · ' + fmtHM(Number(v.minutos_aprobados) || 0) + ' h' : ''}</span>
                   ${v.comentario ? `<div class="text-[10px] text-slate-600 mt-0.5">💬 ${escHtml(v.comentario)}</div>` : ''}
                   <div class="text-[10px] text-slate-400">${escHtml(v.validado_por_nombre || '')}${v.fecha_validacion ? ' · ' + fmtFecha(String(v.fecha_validacion).slice(0, 10)) : ''}</div>`
                : '<span class="px-2 py-0.5 rounded-full font-bold bg-amber-100 text-amber-800">Pendiente</span>';
              const acciones = c.tipo === 'SALIDA_ANTICIPADA'
                ? btn(i, 'JUSTIFICADO', 'Con permiso', 'bg-emerald-600 text-white hover:bg-emerald-700') + ' ' + btn(i, 'APROBADO', '🔄 Compensa saldo', 'bg-teal-100 text-teal-800 hover:bg-teal-200') + ' ' + btn(i, 'RECHAZADO', 'Sin permiso', 'bg-rose-600 text-white hover:bg-rose-700') + ' ' + btn(i, 'TRABAJO_ACREDITADO', 'Olvidó marcar', 'bg-slate-200 text-slate-700 hover:bg-slate-300')
                : c.tipo === 'SIN_SALIDA'
                ? btn(i, 'TRABAJO_ACREDITADO', '✏️ Confirmar horas', 'bg-emerald-600 text-white hover:bg-emerald-700') + ' ' + btn(i, 'RECHAZADO', 'No acreditar', 'bg-slate-200 text-slate-700 hover:bg-slate-300')
                : TIPOS_SUMAN.includes(c.tipo)
                ? btn(i, 'APROBADO', '✅ Aprobar', 'bg-emerald-600 text-white hover:bg-emerald-700') + ' ' + btn(i, 'PARCIAL', '✏️ Parcial', 'bg-teal-100 text-teal-800 hover:bg-teal-200') + ' ' + btn(i, 'RECHAZADO', '❌ Rechazar', 'bg-slate-200 text-slate-700 hover:bg-slate-300')
                : btn(i, 'FALTA', 'Falta', 'bg-rose-600 text-white hover:bg-rose-700') + ' ' + btn(i, 'JUSTIFICADO', 'Justificado', 'bg-indigo-100 text-indigo-800 hover:bg-indigo-200') + ' ' + btn(i, 'TRABAJO_ACREDITADO', 'Trabajó', 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200') + ' ' + btn(i, 'APROBADO', '🔄 Compensa saldo', 'bg-teal-100 text-teal-800 hover:bg-teal-200');
              return `<tr class="border-b border-slate-100 hover:bg-slate-50 ${c.pendiente ? '' : 'opacity-80'}">
                <td class="px-2 py-2 text-center">${c.pendiente && TIPOS_SUMAN.includes(c.tipo) ? `<input type="checkbox" class="val-chk" data-i="${i}">` : ''}</td>
                <td class="px-2 py-2 whitespace-nowrap font-bold">${dow} ${fmtFecha(c.fecha)}</td>
                <td class="px-2 py-2"><div class="font-bold">${escHtml(c.emp.apellidos || '')}, ${escHtml(c.emp.nombres || '')}</div><div class="text-[10px] text-slate-500">${escHtml(c.emp.area_texto || c.emp.nombre_area || '')}</div></td>
                <td class="px-2 py-2 whitespace-nowrap">${turno}</td>
                <td class="px-2 py-2 text-center font-mono whitespace-nowrap">${marcas}</td>
                <td class="px-2 py-2">${caso}</td>
                <td class="px-2 py-2">${estado}</td>
                <td class="px-2 py-2 whitespace-nowrap">${acciones}</td>
              </tr>`;
            }).join('')}
          </tbody>
        </table>`;
    }

    // Guarda la decisión en Django (POST si es nueva, PATCH si ya existía). validado_por lo pone Django.
    async function guardarValidacion(c, decision, minutosAprobados, comentario) {
      const existente = validacionDe(c.empId, c.fecha, c.tipo);
      const body = { empleado: c.empId, fecha: c.fecha, tipo: c.tipo, minutos_registrados: c.minutos || 0,
        minutos_aprobados: minutosAprobados, decision, comentario: comentario || '' };
      const url = existente ? `${API_URL}/HU_ValidacionJornada/${existente.id}/?format=json` : `${API_URL}/HU_ValidacionJornada/?format=json`;
      const res = await fetch(url, { method: existente ? 'PATCH' : 'POST', headers: headersAuth(), body: JSON.stringify(body) });
      if (!res.ok) throw new Error(`HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
      const data = await res.json();
      mapaValidaciones[claveVal(c.empId, c.fecha, c.tipo)] = { ...data, empleado: c.empId };
    }

    const leerMinutos = txt => {
      const s = String(txt || '').trim().replace(',', '.');
      const m = s.match(/^(\d+):(\d{1,2})$/);
      if (m) return Number(m[1]) * 60 + Number(m[2]);
      return /^\d+(\.\d+)?$/.test(s) ? Math.round(Number(s) * 60) : NaN;
    };

    async function accionValidacion(i, decision) {
      const c = casosValidacionActuales[i];
      if (!c) return;
      const nombre = `${c.emp.apellidos || ''}, ${c.emp.nombres || ''} · ${fmtFecha(c.fecha)}`;
      let minutos = null, comentario;
      const que = c.tipo === 'INGRESO_ANTICIPADO' ? 'ingreso anticipado' : 'sobretiempo';
      if (decision === 'APROBADO' && !TIPOS_SUMAN.includes(c.tipo)) {
        // Compensación: usa horas a favor del colaborador
        minutos = c.tipo === 'SIN_MARCACION' ? (c.hor ? minutosTurno(c.hor) : 480) : c.minutos;
        const yaContado = c.val && c.val.decision === 'APROBADO' ? Number(c.val.minutos_aprobados) || 0 : 0;
        const saldo = saldoAcumulado(c.empId, '9999-12-31') + yaContado;
        comentario = prompt(`Compensar ${fmtHM(minutos)} h con su saldo\n${nombre}\n\nSaldo actual: ${fmtSaldo(saldo)}\nQuedará en: ${fmtSaldo(saldo - minutos)}${saldo < minutos ? '\n⚠️ No le alcanza: quedará debiendo horas.' : ''}\n\nComentario (opcional):`, '');
      } else if (decision === 'APROBADO') {
        minutos = c.minutos;
        comentario = prompt(`Aprobar ${fmtHM(c.minutos)} h de ${que}\n${nombre}\n\nComentario (opcional):`, '');
      } else if (decision === 'PARCIAL') {
        const t = prompt(`Aprobar PARTE del ${que} (registrado: ${c.minutos} min)\n${nombre}\n\n¿Cuántos MINUTOS apruebas?`, '');
        if (t === null) return;
        minutos = parseInt(t, 10);
        if (!(minutos > 0 && minutos < c.minutos)) { alert(`Ingresa un número de minutos entre 1 y ${c.minutos - 1}.`); return; }
        comentario = prompt('Motivo de la aprobación parcial (obligatorio):', '');
      } else if (decision === 'RECHAZADO') {
        minutos = 0;
        comentario = prompt(`${c.tipo === 'SALIDA_ANTICIPADA' ? `Salida SIN permiso: se descuentan ${fmtHM(c.minutos)} h del saldo`
          : c.tipo === 'SIN_SALIDA' ? 'No acreditar las horas de este día (queda en 0)' : `Rechazar el ${que} de ${fmtHM(c.minutos)} h`}\n${nombre}\n\nMotivo (obligatorio):`, '');
      } else if (decision === 'FALTA') {
        comentario = prompt(`Confirmar FALTA\n${nombre}\n\nComentario (opcional):`, '');
      } else if (decision === 'JUSTIFICADO') {
        comentario = prompt(`${c.tipo === 'SALIDA_ANTICIPADA' ? 'Salida CON permiso (no se descuenta)' : 'Marcar como JUSTIFICADO (no es falta)'}\n${nombre}\n\nMotivo (obligatorio, ej. descanso médico, permiso):`, '');
      } else if (decision === 'TRABAJO_ACREDITADO') {
        const t = prompt(`El colaborador SÍ trabajó (olvidó marcar)\n${nombre}\n\n¿Cuántas horas trabajó? (ej. 8 o 7:30)`, c.hor ? fmtHM(minutosTurno(c.hor)) : '8');
        if (t === null) return;
        minutos = leerMinutos(t);
        if (!(minutos > 0 && minutos <= 24 * 60)) { alert('Ingresa las horas como 8 o 7:30.'); return; }
        comentario = prompt('¿Cómo se acreditó el trabajo? (obligatorio, ej. "confirmado por el jefe, guía de despacho"):', '');
      }
      if (comentario === null) return;   // canceló
      if (['PARCIAL', 'RECHAZADO', 'JUSTIFICADO', 'TRABAJO_ACREDITADO'].includes(decision) && !String(comentario).trim()) {
        alert('El comentario es obligatorio para esta decisión.'); return;
      }
      try {
        await guardarValidacion(c, decision, minutos, String(comentario).trim());
      } catch (e) {
        alert(`⚠️ No se pudo guardar la validación en Django.\n${e.message}`);
        return;
      }
      renderizarTodo();
    }

    async function aprobarSeleccionados() {
      const idx = [...document.querySelectorAll('.val-chk:checked')].map(x => Number(x.dataset.i));
      if (!idx.length) { alert('Marca primero los casos que quieres aprobar.'); return; }
      const total = idx.reduce((s, i) => s + (casosValidacionActuales[i] ? casosValidacionActuales[i].minutos : 0), 0);
      const comentario = prompt(`Aprobar ${idx.length} casos (${fmtHM(total)} h en total).\n\nComentario (opcional):`, '');
      if (comentario === null) return;
      const fallidos = [];
      for (const i of idx) {
        const c = casosValidacionActuales[i];
        try { await guardarValidacion(c, 'APROBADO', c.minutos, String(comentario).trim()); }
        catch (e) { fallidos.push(`${c.emp.apellidos} ${fmtFecha(c.fecha)}`); }
      }
      if (fallidos.length) alert(`⚠️ No se guardaron ${fallidos.length}: ${fallidos.join(', ')}`);
      renderizarTodo();
    }

    // ============================ 7. REPORTER\u00CDA ============================
    function descargarCSV(nombreArchivo, cabecera, filas) {
      const esc = v => {
        const s = v === null || v === undefined ? '' : String(v);
        return /[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
      };
      const lineas = [cabecera.map(esc).join(';'), ...filas.map(f => f.map(esc).join(';'))];
      const blob = new Blob(['\uFEFF' + lineas.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = nombreArchivo;
      link.click();
    }

    const fmtFecha = iso => iso ? iso.split('-').reverse().join('/') : '';
    // RIT art. 19: la falta de marcación no es inasistencia automática → se muestra como pendiente de validar
    const etiquetaEstado = (e, a) => e !== 'FALTA' ? e : ((a && a._valSM && a._valSM.decision === 'FALTA') ? 'FALTA (validada)' : 'SIN MARCACIÓN (por validar)');
    const fmtHora = h => h ? h.slice(0, 5) : '--:--';

    function rangoReporte() {
      const hoy = new Date();
      const desdeEl = document.getElementById('rep-desde');
      const hastaEl = document.getElementById('rep-hasta');
      if (!desdeEl.value) desdeEl.value = `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, '0')}-01`;
      if (!hastaEl.value) hastaEl.value = hoy.toISOString().slice(0, 10);
      return { desde: desdeEl.value, hasta: hastaEl.value };
    }

    // Asistencias filtradas por Raz\u00F3n Social, Sede (globales) y rango de fechas de Reporter\u00EDa
    function asistenciasParaReporte(ignorarRango, rango) {
      const { desde, hasta } = rango || rangoReporte();
      return asistencias.filter(a => {
        const emp = empleados.find(e => e.id === a.empleado) || {};
        if (filtroRazonActual !== 'TODAS' && obtenerRazonEmp(a.empleado) !== filtroRazonActual) return false;
        if (filtroSedeActual !== 'TODAS' && (emp.nombre_oficina || 'Caminitos') !== filtroSedeActual) return false;
        if (!ignorarRango && a.fecha && (a.fecha < desde || a.fecha > hasta)) return false;
        return true;
      }).sort((x, y) => (x.fecha || '').localeCompare(y.fecha || '') || (x.nombre_completo || '').localeCompare(y.nombre_completo || ''));
    }

    const CAB_BASE = ['Fecha', 'Razon Social', 'Sede', 'DNI', 'Colaborador', 'Area', 'Puesto', 'Turno', 'Horario Turno'];
    function filaBase(a) {
      const emp = empleados.find(e => e.id === a.empleado) || {};
      const hor = a._turno;
      return [fmtFecha(a.fecha), obtenerRazonEmp(a.empleado), emp.nombre_oficina || 'Caminitos', a.dni,
        a.nombre_completo || `${emp.apellidos || ''}, ${emp.nombres || ''}`, emp.nombre_area || '', emp.nombre_puesto || '',
        hor ? `${hor.codigo} - ${hor.nombre}` : 'Sin turno (Descanso)', hor ? `${fmtHora(hor.hora_entrada)} - ${fmtHora(hor.hora_salida)}` : ''];
    }

    // 01 \u00B7 General (tambi\u00E9n lo usan los botones Excel del dashboard, con filtro de estado)
    function exportarExcel(filtroForzado) {
      const estadoFiltro = filtroForzado || filtroEstadoActual;
      // Exporta el día elegido en el tablero (incluye las faltas calculadas)
      const filas = registrosDelDiaTablero().filter(a => {
        if (estadoFiltro === 'TODOS') return true;
        if (estadoFiltro === 'EN_REFRIGERIO') return Boolean(a.hora_inicio_refrigerio && !a.hora_fin_refrigerio);
        return a.estado === estadoFiltro;
      }).sort((x, y) => (x.nombre_completo || '').localeCompare(y.nombre_completo || ''));
      descargarCSV(`Reporte_Asistencia_${estadoFiltro}_${fechaTablero()}.csv`,
        [...CAB_BASE, 'Marcacion 01 (Ingreso Laboral)', 'Marcacion 02 (Ingreso Refrigerio)', 'Marcacion 03 (Salida Refrigerio)', 'Marcacion 04 (Salida Laboral)', 'Minutos Tardanza', 'Horas Trabajadas', 'Extra Ingreso Aprobado (h:mm)', 'Extra Salida Aprobado (h:mm)', 'Salida Anticipada (min)', 'Alerta', 'Estado'],
        filas.map(a => [...filaBase(a), fmtHora(a.hora_entrada), fmtHora(a.hora_inicio_refrigerio), fmtHora(a.hora_fin_refrigerio), fmtHora(a.hora_salida), a.minutos_tardanza, a.horas_trabajadas, fmtHM(a.extra_ingreso_min), fmtHM(a.sobretiempo_min), a.salida_ant_min, alertasJornada(a) || 'OK', etiquetaEstado(a.estado, a)]));
    }

    function reporteGeneral() {
      const { desde, hasta } = rangoReporte();
      const filas = asistenciasParaReporte();
      descargarCSV(`01_Reporte_General_${desde}_a_${hasta}.csv`,
        [...CAB_BASE, 'Marcacion 01 (Ingreso Laboral)', 'Marcacion 02 (Ingreso Refrigerio)', 'Marcacion 03 (Salida Refrigerio)', 'Marcacion 04 (Salida Laboral)', 'Minutos Tardanza', 'Horas Trabajadas', 'Extra Ingreso Aprobado (h:mm)', 'Extra Salida Aprobado (h:mm)', 'Salida Anticipada (min)', 'Alerta', 'Estado'],
        filas.map(a => [...filaBase(a), fmtHora(a.hora_entrada), fmtHora(a.hora_inicio_refrigerio), fmtHora(a.hora_fin_refrigerio), fmtHora(a.hora_salida), a.minutos_tardanza, a.horas_trabajadas, fmtHM(a.extra_ingreso_min), fmtHM(a.sobretiempo_min), a.salida_ant_min, alertasJornada(a) || 'OK', etiquetaEstado(a.estado, a)]));
    }

    // 02 \u00B7 Tardanzas
    function reporteTardanzas() {
      const { desde, hasta } = rangoReporte();
      const filas = asistenciasParaReporte().filter(a => a.minutos_tardanza > 0);
      descargarCSV(`02_Reporte_Tardanzas_${desde}_a_${hasta}.csv`,
        [...CAB_BASE, 'Hora Oficial Ingreso', 'Tolerancia (min)', 'Marcacion 01 (Ingreso)', 'Minutos Tardanza', 'Tardanza (h:mm)'],
        filas.map(a => [...filaBase(a), fmtHora(a._turno.hora_entrada), a._turno.minutos_tolerancia ?? 5, fmtHora(a.hora_entrada), a.minutos_tardanza, fmtHM(a.minutos_tardanza)]));
    }

    // 03 \u00B7 Alertas de refrigerio
    function reporteRefrigerio() {
      const { desde, hasta } = rangoReporte();
      const filas = asistenciasParaReporte().filter(a => evaluarAlertaRefrigerio(a));
      descargarCSV(`03_Reporte_Alertas_Refrigerio_${desde}_a_${hasta}.csv`,
        [...CAB_BASE, 'Marcacion 02 (Ingreso Refrigerio)', 'Marcacion 03 (Salida Refrigerio)', 'Duracion Refrigerio (min)', 'Marcacion 04 (Salida)', 'Alerta'],
        filas.map(a => {
          const dur = (a.hora_inicio_refrigerio && a.hora_fin_refrigerio) ? Math.max(0, horaAMin(a.hora_fin_refrigerio) - horaAMin(a.hora_inicio_refrigerio)) : '';
          return [...filaBase(a), fmtHora(a.hora_inicio_refrigerio), fmtHora(a.hora_fin_refrigerio), dur, fmtHora(a.hora_salida), evaluarAlertaRefrigerio(a)];
        }));
    }

    // 04 \u00B7 Faltas
    function reporteFaltas() {
      const { desde, hasta } = rangoReporte();
      const filas = asistenciasParaReporte().filter(a => a.estado === 'FALTA');
      descargarCSV(`04_Reporte_Sin_Marcacion_${desde}_a_${hasta}.csv`, [...CAB_BASE, 'Estado'], filas.map(a => [...filaBase(a), etiquetaEstado(a.estado, a)]));
    }

    // 05 \u00B7 Sobretiempo (solo suma lo aprobado en 6. Por Validar)
    function reporteSobretiempo() {
      const { desde, hasta } = rangoReporte();
      const filas = asistenciasParaReporte().filter(a => a.minutos_extra_salida > 0 || a.anticipado_min > 0);
      descargarCSV(`05_Reporte_Sobretiempo_${desde}_a_${hasta}.csv`,
        [...CAB_BASE, 'Salida Oficial', 'Marcacion 04 (Salida)', 'Minutos despues de salida', 'Sobretiempo Aprobado (min)', 'Sobretiempo Aprobado (h:mm)', 'Validacion', 'Comentario Jefatura', 'Validado por',
          'Ingreso Oficial', 'Marcacion 01 (Ingreso)', 'Ingreso Anticipado (min, >= 30)', 'Ingreso Anticipado Aprobado (min)', 'Validacion Anticipado', 'Comentario Anticipado'],
        filas.map(a => [...filaBase(a), a._turno ? fmtHora(a._turno.hora_salida) : '', fmtHora(a.hora_salida), a.minutos_extra_salida, a.sobretiempo_min, fmtHM(a.sobretiempo_min),
          a.minutos_extra_salida <= 0 ? '' : a.minutos_extra_salida < UMBRAL_VALIDACION ? `Menos de ${UMBRAL_VALIDACION} min (no requiere validacion)` : (a._valST ? (ETIQ_DECISION[a._valST.decision] || a._valST.decision) : 'Pendiente de validar'),
          a._valST ? (a._valST.comentario || '') : '', a._valST ? (a._valST.validado_por_nombre || '') : '',
          a._turno ? fmtHora(a._turno.hora_entrada) : '', fmtHora(a.hora_entrada), a.anticipado_min, a.extra_ingreso_min,
          !a.anticipado_min ? '' : a._valIA ? etiqDecision('INGRESO_ANTICIPADO', a._valIA.decision) : 'Pendiente de validar', a._valIA ? (a._valIA.comentario || '') : '']));
    }

    // 06 \u00B7 Por colaborador: resumen de todos o detalle diario de uno
    function resumenPorColaborador(filas) {
      const mapa = {};
      filas.forEach(a => {
        const r = mapa[a.empleado] || (mapa[a.empleado] = { a, dias: 0, puntuales: 0, tardanzas: 0, minTard: 0, faltas: 0, minTrab: 0, minSobre: 0, alertas: 0, minAnt: 0, minSal: 0, minComp: 0, saldo: 0 });
        if (a.hora_entrada) r.dias++;
        if (a.estado === 'PUNTUAL') r.puntuales++;
        if (a.estado === 'TARDANZA') { r.tardanzas++; r.minTard += a.minutos_tardanza; }
        if (a.estado === 'FALTA') r.faltas++;
        r.minTrab += Math.round(Number(a.horas_trabajadas) * 60);
        r.minSobre += a.sobretiempo_min;
        r.minAnt += a.extra_ingreso_min || 0;
        r.minSal += a.salida_desc_min || 0;
        r.minComp += a.compensado_min || 0;
        r.saldo += saldoDia(a);
        if (alertasJornada(a)) r.alertas++;
      });
      // Días completos compensados en los mismos meses de las filas
      const meses = new Set(filas.map(a => String(a.fecha).slice(0, 7)));
      Object.values(mapa).forEach(r => {
        const m = sumaMin(diasCompensados(r.a.empleado).filter(v => meses.has(v.fecha.slice(0, 7))));
        r.minComp += m; r.saldo -= m;
      });
      return Object.values(mapa).sort((x, y) => (x.a.nombre_completo || '').localeCompare(y.a.nombre_completo || ''));
    }

    const MESES_LARGOS = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
    const CAB_RESUMEN = ['Razon Social', 'Sede', 'DNI', 'Colaborador', 'Area', 'Dias Asistidos', 'Puntuales', 'Tardanzas', 'Min. Tardanza', 'Sin Marcacion (por validar)', 'Alertas', 'Horas Trabajadas', 'Extra Ingreso', 'Extra Salida', 'Salida Antic. sin permiso', 'Compensado', 'Saldo Periodo', 'Saldo Acumulado'];
    const CAB_DETALLE = ['Fecha', 'Turno', 'Horario', 'Marc. 01', 'Marc. 02', 'Marc. 03', 'Marc. 04', 'Min. Tardanza', 'Horas Trab.', 'Extra Ingreso', 'Extra Salida', 'Salida Antic.', 'Estado', 'Alerta'];
    const CAB_MENSUAL = ['Mes', 'Dias Asistidos', 'Puntuales', 'Tardanzas', 'Min. Tardanza', 'Sin Marcacion (por validar)', 'Alertas', 'Horas Trabajadas', 'Extra Ingreso', 'Extra Salida', 'Salida Antic. sin permiso', 'Compensado', 'Saldo Periodo', 'Saldo Acumulado'];

    // Filtros A\u00F1o / Mes del reporte 06 (por defecto: a\u00F1o y mes actual)
    function rangoRep06() {
      const hoy = new Date();
      const selAnio = document.getElementById('rep06-anio');
      const selMes = document.getElementById('rep06-mes');
      const aniosDatos = asistencias.map(a => Number(String(a.fecha || '').slice(0, 4))).filter(Boolean);
      const anios = [...new Set([hoy.getFullYear(), ...aniosDatos])].sort((x, y) => y - x);
      const valAnio = selAnio.value || String(hoy.getFullYear());
      selAnio.innerHTML = anios.map(y => `<option value="${y}">${y}</option>`).join('');
      selAnio.value = valAnio;
      if (!selMes.dataset.iniciado) { selMes.value = String(hoy.getMonth()); selMes.dataset.iniciado = '1'; }

      const anio = Number(selAnio.value);
      const mes = Number(selMes.value);
      if (mes === -1) return { anio, mes, anual: true, desde: `${anio}-01-01`, hasta: `${anio}-12-31`, etiqueta: `A\u00F1o ${anio} (sumado por mes)` };
      const ultimoDia = new Date(anio, mes + 1, 0).getDate();
      const mm = String(mes + 1).padStart(2, '0');
      return { anio, mes, anual: false, desde: `${anio}-${mm}-01`, hasta: `${anio}-${mm}-${ultimoDia}`, etiqueta: `${MESES_LARGOS[mes]} ${anio}` };
    }

    // Suma varios res\u00FAmenes por colaborador en uno solo (para totales de mes / a\u00F1o)
    function sumarResumenes(lista) {
      return lista.reduce((t, r) => {
        ['dias', 'puntuales', 'tardanzas', 'minTard', 'faltas', 'alertas', 'minTrab', 'minSobre', 'minAnt', 'minSal', 'minComp', 'saldo'].forEach(k => t[k] += r[k]);
        return t;
      }, { dias: 0, puntuales: 0, tardanzas: 0, minTard: 0, faltas: 0, alertas: 0, minTrab: 0, minSobre: 0, minAnt: 0, minSal: 0, minComp: 0, saldo: 0 });
    }
    const cifras = (r, acumulado) => [r.dias, r.puntuales, r.tardanzas, r.minTard, r.faltas, r.alertas, fmtHM(r.minTrab), fmtHM(r.minAnt), fmtHM(r.minSobre), fmtHM(r.minSal), fmtHM(r.minComp), fmtSaldo(r.saldo), fmtSaldo(acumulado)];
    const finDeMes = (anio, m) => `${anio}-${String(m + 1).padStart(2, '0')}-31`;   // solo se compara como texto
    const acumuladoDe = (res, hasta) => [...new Set(res.map(r => r.a.empleado))].reduce((s, id) => s + saldoAcumulado(id, hasta), 0);
    const mesDeFecha = a => Number(String(a.fecha || '').slice(5, 7)) - 1;

    function filaColaborador(r, hasta) {
      const emp = empleados.find(e => e.id === r.a.empleado) || {};
      return [obtenerRazonEmp(r.a.empleado), emp.nombre_oficina || 'Caminitos', r.a.dni, r.a.nombre_completo || `${emp.apellidos}, ${emp.nombres}`, emp.nombre_area || '', ...cifras(r, saldoAcumulado(r.a.empleado, hasta))];
    }

    // Las filas de total/subtotal empiezan con "TOTAL" o "SUBTOTAL" (se resaltan en pantalla y PDF)
    function datosReporteColaborador() {
      const sel = document.getElementById('rep-colaborador').value || 'TODOS';
      const rango = rangoRep06();
      const filas = asistenciasParaReporte(false, rango);
      const mesesConDatos = [...new Set(filas.map(mesDeFecha))].sort((x, y) => x - y);

      if (sel === 'TODOS') {
        if (!rango.anual) {
          const res = resumenPorColaborador(filas);
          const filasOut = res.map(r => filaColaborador(r, rango.hasta));
          if (res.length) filasOut.push([`TOTAL ${rango.etiqueta.toUpperCase()}`, '', '', `${res.length} colaboradores`, '', ...cifras(sumarResumenes(res), acumuladoDe(res, rango.hasta))]);
          return { modo: 'TODOS', rango, cabecera: CAB_RESUMEN, filas: filasOut };
        }
        // Todo el a\u00F1o: cada mes con sus colaboradores y un subtotal mensual
        const filasOut = [];
        const resAnio = [];
        mesesConDatos.forEach(m => {
          const res = resumenPorColaborador(filas.filter(a => mesDeFecha(a) === m));
          res.forEach(r => filasOut.push([MESES_LARGOS[m], ...filaColaborador(r, finDeMes(rango.anio, m))]));
          filasOut.push([`SUBTOTAL ${MESES_LARGOS[m].toUpperCase()}`, '', '', '', `${res.length} colaboradores`, '', ...cifras(sumarResumenes(res), acumuladoDe(res, finDeMes(rango.anio, m)))]);
          resAnio.push(...res);
        });
        if (resAnio.length) filasOut.push([`TOTAL A\u00D1O ${rango.anio}`, '', '', '', '', '', ...cifras(sumarResumenes(resAnio), acumuladoDe(resAnio, rango.hasta))]);
        return { modo: 'TODOS', rango, cabecera: ['Mes', ...CAB_RESUMEN], filas: filasOut };
      }

      const emp = empleados.find(e => e.id === Number(sel)) || {};
      const propias = filas.filter(a => a.empleado === Number(sel));
      if (!rango.anual) {
        // Mes seleccionado: detalle diario + total del mes
        const det = propias.map(a => [fmtFecha(a.fecha), a._turno ? a._turno.codigo : '\u2014', a._turno ? `${fmtHora(a._turno.hora_entrada)}-${fmtHora(a._turno.hora_salida)}` : 'Descanso',
          fmtHora(a.hora_entrada), fmtHora(a.hora_inicio_refrigerio), fmtHora(a.hora_fin_refrigerio), fmtHora(a.hora_salida),
          a.minutos_tardanza, a.horas_trabajadas, celdaValidable(a.anticipado_min, a._valIA, a.extra_ingreso_min),
          celdaValidable(a.minutos_extra_salida >= UMBRAL_VALIDACION ? a.minutos_extra_salida : 0, a._valST, a.sobretiempo_min),
          celdaValidable(a.salida_ant_min, a._valSA, a.salida_desc_min), etiquetaEstado(a.estado, a), alertasJornada(a) || 'OK']);
        const fechas = propias.map(a => a.fecha);
        diasCompensados(Number(sel)).filter(v => v.fecha >= rango.desde && v.fecha <= rango.hasta && !fechas.includes(v.fecha)).forEach(v => {
          const cod = obtenerTurnoFecha(Number(sel), infoDiaDesdeFecha(v.fecha)), h = horarios.find(x => x.codigo === cod);
          let i = fechas.findIndex(f => f > v.fecha); if (i < 0) i = fechas.length;
          fechas.splice(i, 0, v.fecha);
          det.splice(i, 0, [fmtFecha(v.fecha), h ? h.codigo : '—', h ? `${fmtHora(h.hora_entrada)}-${fmtHora(h.hora_salida)}` : 'Descanso', '--:--', '--:--', '--:--', '--:--', 0, '0.00', '0:00', '0:00', '0:00', 'COMPENSADO', `🔄 Descanso a cuenta de su saldo: ${fmtHM(v.minutos_aprobados)} h`]);
        });
        const r = resumenPorColaborador(propias)[0];
        if (r) det.push([`TOTAL ${rango.etiqueta.toUpperCase()}`, '', '', '', '', '', '', r.minTard, fmtHM(r.minTrab), fmtHM(r.minAnt), fmtHM(r.minSobre), fmtHM(r.minSal), `${r.dias} d\u00EDas \u00B7 ${r.tardanzas} tard. \u00B7 ${r.faltas} sin marcaci\u00F3n`, `${r.alertas} alertas`]);
        const acum = saldoAcumulado(Number(sel), rango.hasta);
        const saldo = r ? { r, acum, previo: acum - r.saldo } : null;
        return { modo: 'UNO', emp, rango, cabecera: CAB_DETALLE, filas: det, saldo };
      }
      // Todo el a\u00F1o: una fila sumada por mes + total del a\u00F1o
      const filasOut = [];
      const resAnio = [];
      mesesConDatos.forEach(m => {
        const r = resumenPorColaborador(propias.filter(a => mesDeFecha(a) === m))[0];
        if (!r) return;
        filasOut.push([MESES_LARGOS[m], ...cifras(r, saldoAcumulado(Number(sel), finDeMes(rango.anio, m)))]);
        resAnio.push(r);
      });
      if (resAnio.length) filasOut.push([`TOTAL A\u00D1O ${rango.anio}`, ...cifras(sumarResumenes(resAnio), saldoAcumulado(Number(sel), rango.hasta))]);
      return { modo: 'UNO', emp, rango, cabecera: CAB_MENSUAL, filas: filasOut };
    }

    function renderizarReporteColaborador() {
      const cont = document.getElementById('rep-colaborador-contenido');
      if (!cont) return;
      const d = datosReporteColaborador();
      const titulo = d.modo === 'TODOS'
        ? `Resumen de todos los colaboradores \u00B7 ${d.rango.etiqueta}`
        : `${d.emp.apellidos || ''}, ${d.emp.nombres || ''} (DNI ${d.emp.dni || ''}) \u00B7 ${obtenerRazonEmp(d.emp.id)} \u00B7 ${d.emp.nombre_oficina || ''} \u00B7 ${d.rango.etiqueta}`;
      if (!d.filas.length) {
        cont.innerHTML = `<div class="text-xs text-slate-500 py-6 text-center">${titulo}<br>No hay marcaciones en el periodo seleccionado.</div>`;
        return;
      }
      const filasHtml = d.filas.map(f => {
        const ini = String(f[0]);
        const clase = ini.startsWith('TOTAL') ? 'bg-indigo-100 font-extrabold text-indigo-950'
          : ini.startsWith('SUBTOTAL') ? 'bg-indigo-50 font-bold text-indigo-900' : 'hover:bg-slate-50';
        return `<tr class="${clase}">${f.map(v => `<td class="px-2.5 py-2 border-b border-slate-100">${v}</td>`).join('')}</tr>`;
      }).join('');
      cont.innerHTML = `
        <div class="text-xs font-bold text-indigo-800 mb-2">${titulo}</div>
        <table class="w-full text-left text-xs border border-slate-200">
          <thead class="bg-slate-100 text-slate-600 uppercase font-bold"><tr>${d.cabecera.map(c => `<th class="px-2.5 py-2">${c}</th>`).join('')}</tr></thead>
          <tbody>${filasHtml}</tbody>
        </table>
        ${d.saldo ? tarjetaSaldo(d.saldo, d.rango) : ''}
        <p class="text-[11px] text-slate-500 mt-2"><strong>Extra ingreso</strong> (30 min o más antes) y <strong>Extra salida</strong> (15 min o más después) suman solo lo aprobado en «6. Por Validar»; ⏳ = detectado, falta validar.
          <strong>Salida anticipada</strong> (30 min o más antes): se descuenta solo si fue sin permiso.
          <strong>Saldo</strong> = extra ingreso + extra salida − tardanza − salida anticipada sin permiso − compensado, acumulado desde el ${fmtFecha(SALDO_DESDE)}. No se paga: solo se compensa con descanso o salidas.
          «Horas Trab.» ya viene sin los minutos de tardanza: no los descuentes otra vez.
          Las faltas y el pago por feriado trabajado se ven aparte, no entran al saldo.</p>`;
    }

    // Resumen del saldo de un colaborador en el mes (y lo que arrastra de meses anteriores)
    function tarjetaSaldo({ r, acum, previo }, rango) {
      const it = (t, v, c) => `<div class="px-3 py-2 rounded-lg border border-slate-200"><div class="text-[10px] uppercase font-bold text-slate-500">${t}</div><div class="font-extrabold ${c || 'text-slate-800'}">${v}</div></div>`;
      const color = m => m > 0 ? 'text-emerald-700' : m < 0 ? 'text-rose-700' : 'text-slate-800';
      return `<div class="flex flex-wrap items-center gap-2 mt-3 text-xs">
        ${it('Saldo anterior', fmtSaldo(previo), color(previo))} ${it('+ Extra ingreso', fmtHM(r.minAnt))} ${it('+ Extra salida', fmtHM(r.minSobre))}
        ${it('− Tardanza', fmtHM(r.minTard))} ${it('− Salida antic.', fmtHM(r.minSal))} ${it('− Compensado', fmtHM(r.minComp))}
        ${it(`Saldo ${rango.etiqueta}`, fmtSaldo(r.saldo), color(r.saldo))} ${it('Saldo acumulado', fmtSaldo(acum), color(acum) + ' text-base')}
      </div>`;
    }

    function exportarReporteColaborador() {
      const d = datosReporteColaborador();
      const nombre = d.modo === 'TODOS' ? 'Todos' : `${d.emp.dni}_${(d.emp.apellidos || '').replace(/\s+/g, '_')}`;
      const periodo = d.rango.anual ? `${d.rango.anio}` : `${d.rango.anio}-${String(d.rango.mes + 1).padStart(2, '0')}`;
      descargarCSV(`06_Reporte_Colaborador_${nombre}_${periodo}.csv`, d.cabecera, d.filas);
    }

    function imprimirReporteColaborador() {
      renderizarReporteColaborador();
      const contenido = document.getElementById('rep-colaborador-contenido').innerHTML;
      const v = window.open('', '_blank');
      if (!v) { alert('Permite las ventanas emergentes para generar el PDF.'); return; }
      v.document.write(`<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"><title>06 Reporte por Colaborador</title>
        <style>body{font-family:Arial,sans-serif;font-size:11px;margin:20px;color:#0f172a}table{border-collapse:collapse;width:100%}
        th,td{border:1px solid #cbd5e1;padding:4px 6px;text-align:left}th{background:#f1f5f9;text-transform:uppercase;font-size:10px}
        tr.bg-indigo-50 td{background:#eef2ff;font-weight:bold}tr.bg-indigo-100 td{background:#e0e7ff;font-weight:800}h2{font-size:14px;margin:0 0 8px}</style></head>
        <body><h2>Control de Asistencia \u00B7 06 Reporte por Colaborador y Sobretiempo</h2>${contenido}</body></html>`);
      v.document.close();
      v.focus();
      v.print();
    }


    // ===================== SESIÓN Y ROLES =====================
    // Cada jefe entra con su usuario de Django. Jefatura = EU_Area del usuario.
    // Administradores (ven y editan todo): áreas RRHH y Gerencia, puestos de Gerente, grupo GRUPO_ADMIN de Django
    // y tipo_usuario ADMIN en Django (HU_EmpleadoBiometrico).
    const AREAS_ADMIN = ['RECURSOS HUMANOS', 'GERENCIA'];
    // Grupos de Django (usuario, no ficha del huellero): sirven para quien no marca en el huellero
    const GRUPO_ADMIN = 'HUELLERO ADMIN';
    const GRUPO_EMERGENCIAS = 'HUELLERO EMERGENCIAS';
    // Marcación remota (pestaña 10). Quien está en este grupo y no es jefe (grupo "Huellero") ni admin
    // entra directo a la pestaña 10 y no ve nada más.
    const GRUPO_REMOTO = 'HUELLERO REMOTO';
    const GRUPO_JEFE = 'HUELLERO';
    const puedeMarcarRemoto = () => Boolean(sesion && (sesion.esAdmin || sesion.esRemoto));
    // Permisos especiales y visibilidad por usuario: vienen de Django (tipo_usuario y jefaturas_visibles
    // del colaborador vinculado al usuario, HU_EmpleadoBiometrico) a través de /HU_EmpleadoBiometrico/me/.
    const puedeSubirEmergencias = () => Boolean(sesion && (sesion.esAdmin || sesion.tipoUsuario === 'EMERGENCIAS'));
    // Puestos con acceso a todas las áreas, sin importar su jefatura (ej. Gerente de Operaciones)
    const PUESTOS_ADMIN = ['GERENTE'];
    // jefaturas_visibles puede llegar como IDs de EU_Area (3), nombres ('Atenciones') u objetos ({id, nombre})
    function jefaturaVisible(j) {
      if (j && typeof j === 'object') return { id: j.id ?? null, nombre: j.nombre || '' };
      if (/^\d+$/.test(String(j).trim())) {
        const id = Number(j);
        const a = areasCatalogo.find(x => x.id === id);
        return { id, nombre: a ? a.nombre : '' };
      }
      return { id: null, nombre: String(j || '') };
    }
    function visibilidadSesion() {
      const propias = ((sesion && sesion.jefaturasVisibles) || []).map(jefaturaVisible);
      return { jefaturas: propias.length ? propias : [{ id: null, nombre: sesion ? sesion.jefatura : '' }], areas: null };
    }
    function puedeVerEmpleado(e) {
      if (!sesion || sesion.esAdmin) return true;
      const v = visibilidadSesion();
      if (!v.jefaturas.some(j => (j.id != null && String(j.id) === String(e.id_area)) || (j.nombre && normTxt(j.nombre) === normTxt(e.nombre_area)))) return false;
      // Filtro por área solo si se pudieron leer las sub-áreas; si no, queda la jefatura completa
      if (v.areas && subAreasCatalogo.length) return v.areas.some(a => normTxt(a) === normTxt(e.area_texto));
      return true;
    }
    // Pestaña 11: el administrador ve todas las marcaciones remotas; la jefatura solo las de sus colaboradores
    // (los mismos que ve en las demás pestañas), por usuario vinculado o, si falta, por nombre.
    function equipoSupervision() {
      if (!sesion || sesion.esAdmin) return { todos: true, usuarios: [], nombres: [] };
      return {
        todos: false,
        usuarios: empleados.map(e => e.usuario_id).filter(x => x != null).map(String),
        nombres: empleados.map(e => normTxt(`${e.nombres} ${e.apellidos}`)).filter(Boolean)
      };
    }
    function textoVisibilidad() {
      const v = visibilidadSesion();
      return v.jefaturas.map(j => j.nombre || `Jefatura ${j.id}`).join(', ') + (v.areas ? ` · ${v.areas.join(', ')}` : '');
    }
    let sesion = null;              // { username, nombre, jefatura, area, puesto, esAdmin }

    function normTxt(s) {
      return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();
    }
    function escHtml(s) {
      return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    }

    function leerSesionGuardada() {
      try {
        const s = JSON.parse(sessionStorage.getItem('huellero_sesion') || 'null');
        if (s && s.token && s.sesion) { JWT_TOKEN = s.token; sesion = s.sesion; return true; }
      } catch (e) {}
      return false;
    }
    function guardarSesion() {
      try { sessionStorage.setItem('huellero_sesion', JSON.stringify({ token: JWT_TOKEN, sesion })); } catch (e) {}
    }
    function mostrarLogin(mensaje) {
      document.getElementById('pantalla-login').classList.remove('hidden');
      const m = document.getElementById('login-mensaje');
      m.textContent = mensaje || '';
      m.classList.toggle('hidden', !mensaje);
    }
    function cerrarSesion() {
      try { sessionStorage.removeItem('huellero_sesion'); } catch (e) {}
      location.reload();
    }
    // Permisos del usuario en el Huellero (Django: HU_EmpleadoBiometrico.tipo_usuario y jefaturas_visibles)
    async function leerPerfilHuellero() {
      const normal = { tipo_usuario: 'NORMAL', jefaturas_visibles: [] };
      try {
        const res = await fetch(`${API_URL}/HU_EmpleadoBiometrico/me/?format=json`, { headers: headersAuth() });
        if (!res.ok) {
          console.warn(`⚠️ /HU_EmpleadoBiometrico/me/ respondió HTTP ${res.status}: se entra como usuario normal.`);
          return normal;
        }
        return { ...normal, ...(await res.json()) };
      } catch (e) {
        console.warn('⚠️ No se pudo leer el perfil del Huellero: se entra como usuario normal.', e);
        return normal;
      }
    }

    // Nombres (normalizados) de los grupos de Django del usuario. null = Django no dejó leerlos.
    async function leerGruposUsuario(userId) {
      if (!userId) return null;
      try {
        const res = await fetch(`${API_URL}/users/${userId}/?format=json`, { headers: headersAuth() });
        if (!res.ok) return null;
        const ids = ((await res.json()).groups || []).map(g => {
          if (g && typeof g === 'object') return String(g.id ?? '');
          const m = String(g).match(/groups\/(\d+)/);
          return m ? m[1] : String(g);
        });
        if (!ids.length) return [];
        const grupos = await leerTodoDjango('groups');
        return grupos.filter(g => ids.includes(String(g.id))).map(g => normTxt(g.name));
      } catch (e) {
        console.warn('⚠️ No se pudieron leer los grupos del usuario.', e);
        return null;
      }
    }

    async function iniciarSesion(ev) {
      ev.preventDefault();
      const usuario = document.getElementById('login-usuario').value.trim();
      const clave = document.getElementById('login-clave').value;
      const btn = document.getElementById('login-btn');
      btn.disabled = true; btn.textContent = 'Ingresando…';
      try {
        const res = await fetch(`${API_URL}/api/token/?format=json`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
          body: JSON.stringify({ username: usuario, password: clave })
        });
        if (!res.ok) { mostrarLogin('Usuario o contraseña incorrectos.'); return; }
        const data = await res.json();
        const u = data.user || {};
        const jef = (u.area_id && typeof u.area_id === 'object') ? u.area_id.nombre : (u.area_id || '');
        JWT_TOKEN = data.access;
        const perfil = await leerPerfilHuellero();
        // Si el login ya trae los grupos (nombres u objetos con name) se usan; si no, se leen de /users/ y /groups/
        const gruposToken = Array.isArray(u.groups) ? u.groups.map(g => normTxt(g && typeof g === 'object' ? g.name : g)).filter(x => x && !/^\d+$/.test(x)) : [];
        const gruposLeidos = gruposToken.length ? gruposToken : await leerGruposUsuario(u.id);
        const grupos = gruposLeidos || [];
        if (perfil.tipo_usuario === 'NORMAL' && grupos.includes(GRUPO_EMERGENCIAS)) perfil.tipo_usuario = 'EMERGENCIAS';
        sesion = {
          userId: u.id ?? null,
          username: u.username || usuario,
          nombre: u.full_name || `${u.first_name || ''} ${u.last_name || ''}`.trim() || usuario,
          jefatura: jef,
          area: u.area || '',
          puesto: u.puesto || '',
          esAdmin: AREAS_ADMIN.includes(normTxt(jef)) ||
                   PUESTOS_ADMIN.includes(normTxt(typeof u.puesto === 'object' && u.puesto ? u.puesto.nombre : u.puesto)) ||
                   perfil.tipo_usuario === 'ADMIN' || grupos.includes(GRUPO_ADMIN),
          tipoUsuario: perfil.tipo_usuario,
          jefaturasVisibles: perfil.jefaturas_visibles || [],
          esRemoto: grupos.includes(GRUPO_REMOTO)
        };
        sesion.soloRemoto = sesion.esRemoto && !sesion.esAdmin && !grupos.includes(GRUPO_JEFE);
        // Respaldo si Django no deja leer los grupos: quien no es staff ni admin, tiene ficha vinculada
        // y no tiene jefaturas asignadas solo marca a distancia (nunca entra como jefatura de su área).
        if (!gruposLeidos && !sesion.esAdmin && !u.is_staff && perfil.empleado_id && !sesion.jefaturasVisibles.length) {
          sesion.esRemoto = true;
          sesion.soloRemoto = true;
        }
        if (!sesion.esAdmin && !sesion.soloRemoto && !sesion.jefatura && !sesion.jefaturasVisibles.length) {
          mostrarLogin('Tu usuario no tiene jefatura (EU Área) asignada en Django. Pide a RRHH que la registre.');
          sesion = null; return;
        }
        guardarSesion();
        document.getElementById('login-clave').value = '';
        document.getElementById('pantalla-login').classList.add('hidden');
        aplicarRolEnPantalla();
        if (!sesion.soloRemoto) await sincronizarDesdeApiJairo();
      } catch (e) {
        mostrarLogin('No se pudo conectar con el servidor. Revisa la red.');
      } finally {
        btn.disabled = false; btn.textContent = 'Ingresar';
      }
    }

    function aplicarRolEnPantalla() {
      if (!sesion) return;
      document.getElementById('info-sesion').innerHTML = sesion.esAdmin
        ? `Administrador: <strong class="text-white">${escHtml(sesion.nombre)} (${escHtml(sesion.username)})</strong> · ve todas las jefaturas`
        : `Jefatura <strong class="text-white">${escHtml(textoVisibilidad())}</strong>:${escHtml(sesion.nombre)} (${escHtml(sesion.username)}) · solo ve a sus colaboradores`;
      document.querySelectorAll('.solo-admin').forEach(el => el.classList.toggle('hidden', !sesion.esAdmin));
      document.querySelectorAll('.solo-emergencias').forEach(el => el.classList.toggle('hidden', !puedeSubirEmergencias()));
      document.querySelectorAll('.solo-remoto').forEach(el => el.classList.toggle('hidden', !puedeMarcarRemoto()));
      if (sesion.soloRemoto) {
        // Personal que solo marca a distancia: sin menú, sin filtros, sin datos de otros colaboradores
        document.getElementById('info-sesion').innerHTML = `Marcación remota: <strong class="text-white">${escHtml(sesion.nombre)} (${escHtml(sesion.username)})</strong>`;
        ['barra-navegacion', 'bloque-reglas', 'estado-api-badge'].forEach(id => { const el = document.getElementById(id); if (el) el.classList.add('hidden'); });
        document.querySelectorAll('[onclick="sincronizarDesdeApiJairo()"], #btn-catalogos').forEach(el => el.classList.add('hidden'));
        cambiarTab('remoto');
      }
    }

    // ===================== VACACIONES (SolicitudVacaciones, app de Vacaciones de Django) =====================
    // Solo se consideran solicitudes Aprobadas (AP) o Aprobadas por Supervisor (AS). Solo lectura.
    // La solicitud no trae DNI: se cruza por nombre completo con el colaborador del Huellero.
    const ESTADOS_VAC_OK = ['AP', 'AS'];
    let mapaVacaciones = {};        // `${empId}_${fechaIso}` → { estado, tipo }
    const esVacaciones = (empId, fechaIso) => Boolean(mapaVacaciones[`${empId}_${fechaIso}`]);

    function empleadoPorNombreCompleto(fullname) {
      const t = normTxt(fullname).split(' ').filter(Boolean);
      if (!t.length) return null;
      const exacto = empleados.find(e => normTxt(`${e.nombres} ${e.apellidos}`) === t.join(' '));
      if (exacto) return exacto;
      // Nombre más corto en Vacaciones (ej. "Javier Balbuena" ↔ "Javier Balbuena Hidalgo"): todas sus palabras deben estar
      const cand = empleados.filter(e => { const p = new Set(normTxt(`${e.nombres} ${e.apellidos}`).split(' ')); return t.length >= 2 && t.every(x => p.has(x)); });
      return cand.length === 1 ? cand[0] : null;
    }

    async function leerVacacionesAprobadas() {
      try {
        return await leerTodoDjango('SolicitudVacaciones/aprobadas');
      } catch (e) {
        if (!/HTTP 404/.test(String(e && e.message))) throw e;
        // Servidor sin esa ruta: se arma desde el listado completo, que pesa mucho más
        return (await leerTodoDjango('SolicitudVacaciones')).map(s => ({
          fullname: s.usuario_id && typeof s.usuario_id === 'object' ? s.usuario_id.fullname : s.usuario_id,
          fecha_inicio: s.fecha_inicio, fecha_final: s.fecha_final, tipo: s.tipo_solicitud,
          estado: s.estado_solicitud && typeof s.estado_solicitud === 'object' ? Object.keys(s.estado_solicitud)[0] : String(s.estado_solicitud || '')
        }));
      }
    }

    async function cargarVacacionesDesdeDjango(pedido) {
      avisoVacaciones = '';
      try {
        const lista = await (pedido || leerVacacionesAprobadas());
        const mapa = {};
        const porNombre = new Map();   // cada persona tiene varias solicitudes: se busca una sola vez
        lista.forEach(s => {
          if (!ESTADOS_VAC_OK.includes(s.estado) || !s.fecha_inicio || !s.fecha_final) return;
          if (!porNombre.has(s.fullname)) porNombre.set(s.fullname, empleadoPorNombreCompleto(s.fullname));
          const emp = porNombre.get(s.fullname);
          if (!emp) return;
          const d = new Date(`${s.fecha_inicio}T12:00:00`), fin = new Date(`${s.fecha_final}T12:00:00`);
          for (let i = 0; d <= fin && i < 400; i++, d.setDate(d.getDate() + 1)) {
            const f = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
            mapa[`${emp.id}_${f}`] = { estado: s.estado, tipo: s.tipo };
          }
        });
        mapaVacaciones = mapa;
      } catch (e) {
        avisoVacaciones = ' · ⚠️ vacaciones no disponibles';
        console.warn('⚠️ SolicitudVacaciones no disponible: no se muestran vacaciones.', e);
      }
    }

    // ===================== SUB-ÁREAS PROPIAS DEL HUELLERO (HU_SubArea) =====================
    let subAreasCatalogo = [];      // { id, nombre, id_area, activo }
    const idDe = v => (v && typeof v === 'object') ? Number(v.id) : (v == null || v === '' ? null : Number(v));
    const nombreSubArea = id => (subAreasCatalogo.find(s => s.id === id) || {}).nombre || '';

    async function cargarSubAreasDesdeDjango(forzar = false) {
      try {
        subAreasCatalogo = (await leerCatalogo('HU_SubArea', forzar))
          .map(s => ({ id: s.id, nombre: s.nombre, id_area: idDe(s.id_area), activo: s.activo !== false }))
          .sort((a, b) => a.nombre.localeCompare(b.nombre));
      } catch (e) { console.warn('⚠️ HU_SubArea no disponible.', e); }
    }

    // Lista de sub-áreas de la jefatura elegida en el formulario de colaborador
    function poblarSubAreasForm(seleccion) {
      const sel = document.getElementById('emp-sub-area');
      if (!sel) return;
      const idArea = Number(document.getElementById('emp-area').value);
      const previo = seleccion !== undefined ? seleccion : Number(sel.value) || null;
      const lista = subAreasCatalogo.filter(s => s.id_area === idArea && (s.activo || s.id === previo));
      sel.innerHTML = `<option value="">(Sin sub-área)</option>` +
        lista.map(s => `<option value="${s.id}">${escHtml(s.nombre)}${s.activo ? '' : ' (inactiva)'}</option>`).join('');
      sel.value = lista.some(s => s.id === previo) ? String(previo) : '';
    }

    async function crearSubArea() {
      if (!(sesion && sesion.esAdmin)) return;
      const selArea = document.getElementById('emp-area');
      const idArea = Number(selArea.value);
      const jef = (areasCatalogo.find(a => a.id === idArea) || {}).nombre || '';
      if (!idArea) { alert('Primero elige la Jefatura.'); return; }
      const nombre = (prompt(`Nueva sub-área para la jefatura "${jef}":\n(ej. Almacén Principal)`) || '').trim();
      if (!nombre) return;
      const existe = subAreasCatalogo.find(s => s.id_area === idArea && normTxt(s.nombre) === normTxt(nombre));
      if (existe) { alert(`"${existe.nombre}" ya existe en ${jef}.`); poblarSubAreasForm(existe.id); return; }
      try {
        const resp = await fetch(`${API_URL}/HU_SubArea/?format=json`, {
          method: 'POST', headers: headersAuth(), body: JSON.stringify({ nombre, id_area: idArea, activo: true })
        });
        if (!resp.ok) { alert(`⚠️ Django no creó la sub-área (HTTP ${resp.status}): ${(await resp.text()).slice(0, 200)}`); return; }
        const nueva = await resp.json();
        await cargarSubAreasDesdeDjango(true);
        poblarSubAreasForm(nueva.id);
      } catch (err) { alert('⚠️ No se pudo conectar con Django. La sub-área no se creó.'); }
    }

    // Jefaturas y puestos desde los catálogos de Django (EU_Area / EU_Puesto)
    async function cargarCatalogosEU() {
      // Se cargan por separado: si un catálogo no tiene permiso (403) el otro igual se usa
      const [areas, puestos] = await Promise.allSettled([leerCatalogo('EU_Area'), leerCatalogo('EU_Puesto')]);
      if (areas.status === 'fulfilled' && areas.value.length) areasCatalogo = areas.value.map(a => ({ id: a.id, nombre: a.nombre })).sort((a, b) => a.nombre.localeCompare(b.nombre));
      else if (areas.status === 'rejected') console.warn('⚠️ EU_Area no disponible.', areas.reason);
      if (puestos.status === 'fulfilled' && puestos.value.length) puestosCatalogo = puestos.value.map(p => ({ id: p.id, nombre: p.nombre })).sort((a, b) => a.nombre.localeCompare(b.nombre));
      else if (puestos.status === 'rejected') console.warn('⚠️ EU_Puesto no disponible.', puestos.reason);
      aplicarRolEnPantalla();   // la cabecera muestra el nombre de las jefaturas visibles que llegaron como ID
    }

    // ===================== PROGRAMACIÓN MENSUAL POR JEFATURA → ÁREA =====================
    // Cada celda se guarda en Django (HU_AsignacionTurno). Celda vacía = turno base del colaborador
    // (domingo vacío = no labora). Los días de descanso/vacaciones no se registran aquí.
    const DIAS_CORTOS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
    const SIN_AREA = '(Sin área)';

    function jefaturasVisibles() {
      return [...new Set(empleados.map(e => e.nombre_area).filter(Boolean))].sort((a, b) => a.localeCompare(b));
    }

    function empleadosProgramacion() {
      const jef = document.getElementById('prog-jefatura').value;
      const area = document.getElementById('prog-area').value;
      return empleados
        .filter(e => (jef === 'TODAS' || e.nombre_area === jef) && (area === 'TODAS' || (e.area_texto || SIN_AREA) === area))
        .sort((a, b) => (a.nombre_area || '').localeCompare(b.nombre_area || '') ||
                        (a.area_texto || SIN_AREA).localeCompare(b.area_texto || SIN_AREA) ||
                        a.apellidos.localeCompare(b.apellidos));
    }

    function poblarFiltrosProgramacion() {
      const selJ = document.getElementById('prog-jefatura');
      const selA = document.getElementById('prog-area');
      if (!selJ || !selA) return;
      const jefs = jefaturasVisibles();
      const valJ = selJ.value;
      selJ.innerHTML = (sesion && sesion.esAdmin ? `<option value="TODAS">🏢 Todas las jefaturas (${jefs.length})</option>` : '') +
        jefs.map(j => `<option value="${escHtml(j)}">${escHtml(j)} (${empleados.filter(e => e.nombre_area === j).length})</option>`).join('');
      selJ.value = jefs.includes(valJ) || valJ === 'TODAS' ? valJ : (selJ.options[0] ? selJ.options[0].value : '');
      selJ.disabled = !(sesion && sesion.esAdmin) && jefs.length <= 1;

      const jef = selJ.value;
      // Solo sub-áreas reales (quien no tiene sub-área sigue apareciendo en "Todas las áreas")
      const areas = [...new Set(empleados.filter(e => jef === 'TODAS' || e.nombre_area === jef).map(e => e.area_texto).filter(Boolean))].sort();
      const valA = selA.value;
      selA.innerHTML = `<option value="TODAS">Todas las áreas (${areas.length})</option>` +
        areas.map(a => `<option value="${escHtml(a)}">${escHtml(a)}</option>`).join('');
      selA.value = areas.includes(valA) ? valA : 'TODAS';
    }

    function diasDelMesSel() {
      const anio = Number(document.getElementById('cal-anio').value || 2026);
      const mes = Number(document.getElementById('prog-mes').value);
      const ultimo = new Date(anio, mes + 1, 0).getDate();
      const lista = [];
      for (let d = 1; d <= ultimo; d++) {
        const dow = new Date(anio, mes, d).getDay();
        lista.push({
          fechaIso: `${anio}-${String(mes + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
          anio, mesIndex: mes, diaMes: d, dow, esDomingo: dow === 0, esSabado: dow === 6,
          etiqueta: `${DIAS_CORTOS[dow]} ${String(d).padStart(2, '0')}/${String(mes + 1).padStart(2, '0')}`
        });
      }
      return lista;
    }

    // Mínimo de personas por día que fija cada jefatura para cada área (se recuerda en este equipo)
    function claveMinimo(jef, area) { return `huellero_minimo_${normTxt(jef)}_${normTxt(area)}`; }
    function leerMinimo(jef, area) { try { return Number(localStorage.getItem(claveMinimo(jef, area)) || 0); } catch (e) { return 0; } }
    function guardarMinimo(jef, area, val) {
      try { localStorage.setItem(claveMinimo(jef, area), String(Math.max(0, Number(val) || 0))); } catch (e) {}
      renderizarProgramacionMensual();
    }

    // ---------- Límite legal: 48 h semanales (RIT art. 17) ----------
    const MAX_HORAS_SEMANA = 48;
    function minutosTurno(hor) {
      const m = String(hor.horas_totales_texto || '').match(/^(\d+)(?::(\d+))?/);
      if (m) return Number(m[1]) * 60 + Number(m[2] || 0);
      const e = horaAMin(hor.hora_entrada); let x = horaAMin(hor.hora_salida);
      if (x <= e) x += 24 * 60;
      return x - e - (hor.tiene_refrigerio !== false ? 60 : 0);
    }
    // Semanas (lunes a domingo) que tocan el mes y superan 48 h. Los días de otro mes solo cuentan si ese mes está programado.
    function semanasExcedidas(empId, dias) {
      const lunes = [...new Set(dias.map(d => { const f = new Date(d.anio, d.mesIndex, d.diaMes); f.setDate(f.getDate() - ((f.getDay() + 6) % 7)); return f.getTime(); }))];
      const mesSel = dias.length ? dias[0].fechaIso.slice(0, 7) : '';
      const iso = f => `${f.getFullYear()}-${String(f.getMonth() + 1).padStart(2, '0')}-${String(f.getDate()).padStart(2, '0')}`;
      return lunes.map(t => {
        let min = 0; const ini = new Date(t), fin = new Date(t); fin.setDate(fin.getDate() + 6);
        for (let i = 0; i < 7; i++) {
          const f = new Date(t); f.setDate(f.getDate() + i);
          const fi = iso(f);
          if (fi.slice(0, 7) !== mesSel && !mesProgramado(empId, fi)) continue;
          const cod = obtenerTurnoFecha(empId, infoDiaDesdeFecha(fi));
          const hor = cod ? horarios.find(h => h.codigo === cod) : null;
          if (hor) min += minutosTurno(hor);
        }
        return { desde: iso(ini), hasta: iso(fin), min };
      }).filter(w => w.min > MAX_HORAS_SEMANA * 60);
    }
    const fmtHorasMin = m => `${Math.floor(m / 60)}${m % 60 ? ':' + String(m % 60).padStart(2, '0') : ''} h`;

    function renderizarProgramacionMensual() {
      const cont = document.getElementById('contenedor-programacion-mensual');
      if (!cont) return;
      poblarFiltrosProgramacion();
      const dias = diasDelMesSel();
      const lista = empleadosProgramacion();
      const hoyIso = new Date().toISOString().slice(0, 10);

      const grupos = [];
      lista.forEach(e => {
        const clave = `${e.nombre_area}||${e.area_texto || SIN_AREA}`;
        let g = grupos.find(x => x.clave === clave);
        if (!g) { g = { clave, jefatura: e.nombre_area, area: e.area_texto || SIN_AREA, emps: [] }; grupos.push(g); }
        g.emps.push(e);
      });

      let explicitos = 0;
      lista.forEach(e => dias.forEach(d => { if (`${e.id}_${d.fechaIso}` in mapaTurnosFecha) explicitos++; }));
      const excesoSemanas = {};
      lista.forEach(e => { const w = semanasExcedidas(e.id, dias); if (w.length) excesoSemanas[e.id] = w; });
      const nExceso = Object.keys(excesoSemanas).length;
      document.getElementById('resumen-programacion').innerHTML = `
        <span class="px-2.5 py-1 rounded-lg bg-indigo-100 text-indigo-900 font-extrabold">👥 ${lista.length} colaboradores</span>
        <span class="px-2.5 py-1 rounded-lg bg-emerald-100 text-emerald-800 font-bold">✅ ${explicitos} días programados en Django</span>
        ${nExceso ? `<span class="px-2.5 py-1 rounded-lg bg-rose-100 text-rose-800 font-extrabold border border-rose-300" title="RIT art. 17: máximo 48 h semanales">⚠️ ${nExceso} colaborador(es) con semanas de más de ${MAX_HORAS_SEMANA} h</span>` : `<span class="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 font-bold">✓ Ninguna semana supera ${MAX_HORAS_SEMANA} h</span>`}
        <span class="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-600 font-bold">Celda vacía = Descanso · 🏖️ = vacaciones aprobadas (app Vacaciones) · Mes sin programar = turno base</span>`;

      if (!lista.length) {
        cont.innerHTML = `<div class="p-6 text-center text-xs text-slate-500">No hay colaboradores registrados para este filtro.</div>`;
        return;
      }

      const opcionesTurno = horarios.map(h => [h.codigo, `${h.codigo} ${h.hora_entrada.slice(0, 5)}-${h.hora_salida.slice(0, 5)}`]);
      let html = `
        <table class="text-xs border-collapse">
          <thead class="bg-slate-900 text-white sticky top-0 z-20">
            <tr>
              <th class="px-2.5 py-2 border-r border-slate-700 text-left sticky left-0 bg-slate-900 z-30 min-w-[240px]">Colaborador (DNI · Puesto)</th>
              ${dias.map(d => `<th class="px-1 py-1.5 border-r border-slate-700 text-center min-w-[96px] ${d.esDomingo ? 'bg-rose-950 text-rose-200' : d.esSabado ? 'bg-indigo-950 text-indigo-200' : ''} ${d.fechaIso === hoyIso ? 'ring-2 ring-amber-400 ring-inset' : ''}">
                  <div class="text-[10px] font-normal opacity-80">${DIAS_CORTOS[d.dow]}</div>
                  <div class="font-extrabold">${String(d.diaMes).padStart(2, '0')}</div>
                </th>`).join('')}
            </tr>
          </thead>
          <tbody>`;

      grupos.forEach(g => {
        const minimo = leerMinimo(g.jefatura, g.area);
        html += `
          <tr class="bg-indigo-50 border-t-2 border-indigo-300">
            <td class="px-2.5 py-1.5 sticky left-0 bg-indigo-50 z-10 border-r border-indigo-200">
              <div class="font-extrabold text-indigo-950 text-[11px]">${escHtml(g.area)}</div>
              <div class="text-[10px] text-indigo-700">Jefatura ${escHtml(g.jefatura)} · ${g.emps.length} colab.</div>
            </td>
            <td colspan="${dias.length}" class="px-2 py-1.5 text-[11px] text-indigo-900">
              Mínimo de personas por día:
              <input type="number" min="0" value="${minimo}" data-jef="${escHtml(g.jefatura)}" data-area="${escHtml(g.area)}"
                     onchange="guardarMinimo(this.dataset.jef, this.dataset.area, this.value)"
                     class="w-14 ml-1 px-1.5 py-0.5 rounded border border-indigo-300 bg-white font-bold text-center" />
              <span class="text-indigo-600 ml-1">(0 = sin control)</span>
            </td>
          </tr>`;

        g.emps.forEach(e => {
          const base = horarios.find(h => h.id === e.horario);
          html += `
            <tr class="hover:bg-slate-50 border-b border-slate-200">
              <td class="px-2.5 py-1 border-r border-slate-300 sticky left-0 bg-white z-10">
                <div class="font-extrabold text-slate-900 text-[11px] leading-tight">${escHtml(e.apellidos)}, ${escHtml(e.nombres)}</div>
                <div class="text-[10px] text-slate-500 font-mono">${escHtml(e.dni)} · ${escHtml(e.nombre_puesto)} · base ${base ? base.codigo : '—'}</div>
                ${(excesoSemanas[e.id] || []).map(w => `<div class="mt-0.5 inline-block text-[10px] font-extrabold text-rose-800 bg-rose-100 border border-rose-300 rounded px-1" title="RIT art. 17: la jornada no excede 48 h semanales. El exceso sería sobretiempo.">⚠️ ${fmtFecha(w.desde).slice(0, 5)}–${fmtFecha(w.hasta).slice(0, 5)}: ${fmtHorasMin(w.min)} · máx. ${MAX_HORAS_SEMANA} h</div>`).join(' ')}
              </td>
              ${dias.map(d => {
                const k = `${e.id}_${d.fechaIso}`;
                const explicito = mapaTurnosFecha[k] || '';
                const efectivo = obtenerTurnoFecha(e.id, d);
                const vac = esVacaciones(e.id, d.fechaIso);
                const fer = feriadoDe(d.fechaIso);
                const textoVacio = vac ? '🏖️ Vacaciones' : fer ? '🎉 Feriado' : (efectivo ? `· base ${efectivo}` : 'Descanso');
                const clase = vac
                  ? 'border-sky-300 bg-sky-50 text-sky-800 font-bold'
                  : explicito
                  ? 'border-emerald-400 bg-emerald-50 text-emerald-950 font-extrabold'
                  : d.esDomingo ? 'border-rose-100 bg-rose-50/40 text-rose-300' : 'border-slate-200 bg-white text-slate-400';
                return `<td class="p-0.5 border-r border-slate-200 ${d.esDomingo ? 'bg-rose-50/30' : ''}">
                  <select onchange="cambiarTurnoFecha(${e.id}, '${d.fechaIso}', this.value)" title="${escHtml(e.apellidos)} · ${d.etiqueta}${fer ? ' · Feriado: ' + fer : ''}"
                          class="w-full px-0.5 py-1 rounded border font-mono text-[10px] ${clase}">
                    <option value="" ${explicito === '' || vac ? 'selected' : ''}>${textoVacio}</option>
                    ${opcionesTurno.map(([cod, txt]) => `<option value="${cod}" ${explicito === cod && !vac ? 'selected' : ''}>${txt}</option>`).join('')}
                  </select>
                </td>`;
              }).join('')}
            </tr>`;
        });

        html += `
          <tr class="bg-slate-50 border-b-2 border-slate-300">
            <td class="px-2.5 py-1 sticky left-0 bg-slate-50 z-10 border-r border-slate-300 text-[10px] font-extrabold text-slate-700">👥 Programados por día</td>
            ${dias.map(d => {
              const trabajan = g.emps.filter(e => obtenerTurnoFecha(e.id, d));
              const n = trabajan.length;
              const detalle = Object.entries(trabajan.reduce((acc, e) => { const c = obtenerTurnoFecha(e.id, d); acc[c] = (acc[c] || 0) + 1; return acc; }, {}))
                .map(([c, x]) => `${c}: ${x}`).join(' · ');
              const falta = minimo > 0 && n < minimo;
              return `<td class="px-1 py-1 text-center border-r border-slate-200 font-extrabold ${falta ? 'bg-rose-200 text-rose-800' : 'text-slate-700'}" title="${detalle || 'nadie'}">
                ${n}${falta ? ' ⚠️' : ''}</td>`;
            }).join('')}
          </tr>`;
      });

      html += '</tbody></table>';
      cont.innerHTML = html;
    }

    // ---------- Formato Excel (CSV) por jefatura ----------
    function descargarFormatoProgramacion() {
      const dias = diasDelMesSel();
      const lista = empleadosProgramacion();
      if (!lista.length) { alert('No hay colaboradores en este filtro.'); return; }
      const mes = MESES_LARGOS[dias[0].mesIndex].toUpperCase();
      const jef = document.getElementById('prog-jefatura').value;
      const cab = ['Jefatura', 'Área', 'Puesto', 'DNI', 'Colaborador', 'Turno base', ...dias.map(d => d.etiqueta)];
      const filas = lista.map(e => {
        const base = horarios.find(h => h.id === e.horario);
        return [e.nombre_area, e.area_texto || SIN_AREA, e.nombre_puesto, e.dni, `${e.apellidos}, ${e.nombres}`, base ? base.codigo : '',
          ...dias.map(d => mapaTurnosFecha[`${e.id}_${d.fechaIso}`] || '')];
      });
      filas.push([]);
      filas.push(['Turnos válidos:', horarios.map(h => `${h.codigo}=${h.hora_entrada.slice(0, 5)}-${h.hora_salida.slice(0, 5)}`).join('  ')]);
      filas.push(['Celda vacía = turno base. Si necesitas un horario que no está, pide al administrador que lo cree (pestaña 3).']);
      descargarCSV(`PROGRAMACION_${jef.replace(/[^A-Z0-9]/gi, '_')}_${mes}_${dias[0].anio}.csv`, cab, filas);
    }

    // Convierte lo escrito en el Excel a un código de turno existente
    function interpretarCeldaTurno(valor) {
      const v = String(valor || '').trim().toUpperCase();
      if (!v) return { cod: '' };
      const mCod = v.match(/^(T\d+)\b/);
      if (mCod) {
        return horarios.some(h => h.codigo === mCod[1]) ? { cod: mCod[1] } : { error: `el turno ${mCod[1]} no existe` };
      }
      const mRango = v.match(/^(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})$/);
      if (mRango) {
        const ent = `${mRango[1].padStart(2, '0')}:${mRango[2]}`, sal = `${mRango[3].padStart(2, '0')}:${mRango[4]}`;
        const h = horarios.find(x => x.hora_entrada.slice(0, 5) === ent && x.hora_salida.slice(0, 5) === sal);
        return h ? { cod: h.codigo } : { error: `no existe un turno ${ent}-${sal} (pide al administrador que lo cree en la pestaña 3)` };
      }
      if (/^(DESCANSO|VACACIONES|FERIADO|LICENCIA|DESCANSO MEDICO|DM|PERMISO|LIBRE)$/.test(v)) return { cod: '', ignorado: true };
      return { error: `valor no reconocido "${valor}"` };
    }

    function separarCSV(linea, sep) {
      const out = []; let cur = ''; let q = false;
      for (let i = 0; i < linea.length; i++) {
        const c = linea[i];
        if (q) {
          if (c === '"' && linea[i + 1] === '"') { cur += '"'; i++; }
          else if (c === '"') q = false;
          else cur += c;
        } else if (c === '"') q = true;
        else if (c === sep) { out.push(cur); cur = ''; }
        else cur += c;
      }
      out.push(cur);
      return out.map(x => x.trim());
    }

    let importacionPendiente = null;

    function importarFormatoProgramacion(ev) {
      const archivo = ev.target.files && ev.target.files[0];
      ev.target.value = '';
      if (!archivo) return;
      const lector = new FileReader();
      lector.onload = () => {
        const texto = String(lector.result || '').replace(/^﻿/, '');
        const lineas = texto.split(/\r?\n/).filter(l => l.trim());
        if (lineas.length < 2) { alert('⚠️ El archivo está vacío.'); return; }
        const sep = lineas[0].includes(';') ? ';' : (lineas[0].includes('\t') ? '\t' : ',');
        const cab = separarCSV(lineas[0], sep);
        const iDni = cab.findIndex(c => normTxt(c) === 'DNI');
        if (iDni < 0) { alert('⚠️ No encuentro la columna DNI. Usa el formato descargado con el botón 1.'); return; }
        const anio = Number(document.getElementById('cal-anio').value || 2026);
        const colFecha = {};
        cab.forEach((c, i) => {
          const m = c.match(/(\d{1,2})\/(\d{1,2})/);
          if (m) colFecha[i] = `${anio}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
        });
        if (!Object.keys(colFecha).length) { alert('⚠️ No encuentro columnas de días (ej. "Lun 02/11").'); return; }

        const cambios = [], errores = [];
        let sinCambio = 0, ignorados = 0;
        for (let i = 1; i < lineas.length; i++) {
          const cols = separarCSV(lineas[i], sep);
          const dni = String(cols[iDni] || '').replace(/\.0$/, '').trim();
          if (!/^\d{6,}$/.test(dni)) continue;           // filas de notas al pie
          const emp = empleados.find(e => e.dni === dni);
          if (!emp) { errores.push(`Fila ${i + 1}: DNI ${dni} no está registrado${sesion && !sesion.esAdmin ? ' en tu jefatura' : ''}.`); continue; }
          Object.entries(colFecha).forEach(([ci, fechaIso]) => {
            const r = interpretarCeldaTurno(cols[ci]);
            if (r.error) { errores.push(`Fila ${i + 1} · ${emp.apellidos} · ${fmtFecha(fechaIso)}: ${r.error}.`); return; }
            if (r.ignorado) ignorados++;
            const actual = mapaTurnosFecha[`${emp.id}_${fechaIso}`] || '';
            if (actual === r.cod) { sinCambio++; return; }
            cambios.push({ empId: emp.id, nombre: `${emp.apellidos}, ${emp.nombres}`, fechaIso, cod: r.cod, antes: actual });
          });
        }
        importacionPendiente = cambios;
        document.getElementById('imp-resumen').innerHTML = `
          <div class="grid grid-cols-3 gap-2 text-center">
            <div class="p-2 rounded-lg bg-emerald-50 border border-emerald-200"><div class="text-2xl font-extrabold text-emerald-700">${cambios.length}</div><div class="text-[11px] font-bold text-emerald-800">días a guardar</div></div>
            <div class="p-2 rounded-lg bg-slate-50 border border-slate-200"><div class="text-2xl font-extrabold text-slate-600">${sinCambio}</div><div class="text-[11px] font-bold text-slate-600">sin cambio</div></div>
            <div class="p-2 rounded-lg ${errores.length ? 'bg-rose-50 border-rose-300' : 'bg-slate-50 border-slate-200'} border"><div class="text-2xl font-extrabold ${errores.length ? 'text-rose-700' : 'text-slate-400'}">${errores.length}</div><div class="text-[11px] font-bold ${errores.length ? 'text-rose-800' : 'text-slate-500'}">con error (no se guardan)</div></div>
          </div>
          ${ignorados ? `<p class="text-[11px] text-slate-500 mt-2">${ignorados} celdas con DESCANSO / VACACIONES / FERIADO se tomaron como vacías (turno base).</p>` : ''}`;
        document.getElementById('imp-errores').innerHTML = errores.length
          ? `<div class="font-bold text-rose-800 mb-1">Corrige estas celdas en tu Excel y vuelve a subirlo:</div>` +
            errores.slice(0, 80).map(x => `<div>• ${escHtml(x)}</div>`).join('') + (errores.length > 80 ? `<div>… y ${errores.length - 80} más.</div>` : '')
          : '<div class="text-emerald-700 font-bold">Sin errores.</div>';
        document.getElementById('imp-confirmar').disabled = !cambios.length;
        document.getElementById('modal-importacion').classList.remove('hidden');
      };
      lector.readAsText(archivo, 'UTF-8');
    }

    function cerrarModalImportacion() {
      importacionPendiente = null;
      document.getElementById('modal-importacion').classList.add('hidden');
    }

    async function confirmarImportacion() {
      const cambios = importacionPendiente || [];
      document.getElementById('modal-importacion').classList.add('hidden');
      importacionPendiente = null;
      if (!cambios.length) return;
      let hechos = 0;
      const fallidos = [];
      for (let i = 0; i < cambios.length; i += 5) {
        await Promise.all(cambios.slice(i, i + 5).map(async c => {
          try {
            await guardarAsignacionDjango(c.empId, c.fechaIso, c.cod);
            const k = `${c.empId}_${c.fechaIso}`;
            if (c.cod) mapaTurnosFecha[k] = c.cod; else delete mapaTurnosFecha[k];
          } catch (e) { fallidos.push(`${c.nombre} ${fmtFecha(c.fechaIso)}`); }
          hechos++;
        }));
        mostrarEstadoTurnos(`Guardando en Django… ${hechos}/${cambios.length} días`);
      }
      renderizarTodo();
      if (fallidos.length) {
        mostrarEstadoTurnos(`⚠️ ${fallidos.length} de ${cambios.length} días no se guardaron (ej. ${fallidos.slice(0, 3).join(', ')}). Vuelve a subir el archivo.`, 'error');
      } else {
        mostrarEstadoTurnos(`✅ ${cambios.length} días guardados en Django.`, 'ok');
      }
    }

    // Arranque: si ya hay sesión en esta pestaña entra directo; si no, pide usuario y contraseña
    try { localStorage.removeItem('huellero_prog_turnos_2026_v2'); } catch (e) {}   // datos viejos del panel anterior
    (function arrancar() {
      const hoy = new Date();
      const selMes = document.getElementById('prog-mes');
      if (selMes) selMes.value = String(hoy.getMonth());
      // Año actual en ambos selectores de año (si existe la opción)
      ['cal-anio', 'prog-anio'].forEach(id => {
        const s = document.getElementById(id);
        if (s && [...s.options].some(o => o.value === String(hoy.getFullYear()))) s.value = String(hoy.getFullYear());
      });
      if (leerSesionGuardada()) { aplicarRolEnPantalla(); sincronizarDesdeApiJairo(); }
      else mostrarLogin();
    })();

  Object.assign(window, {
    actualizarCatalogos,
    accionValidacion,
    actualizarBadgeValidar,
    actualizarSelectoresMasivos,
    alertasJornada,
    aplicarRolEnPantalla,
    aplicarTurnoMasivoAlMes,
    aplicarValidacionSinMarcacion,
    aprobarSeleccionados,
    asistenciasParaReporte,
    avisarEmergencia,
    calcularHorasSemana,
    calcularRecordMes,
    cambiarFiltroCalendario,
    cambiarAnioProgramacion,
    cambiarFiltroRazonSocial,
    cambiarFiltroSede,
    cambiarMesTardanzas,
    cambiarMesValidar,
    cambiarTab,
    cambiarTurnoFecha,
    cancelarEdicionEmpleado,
    cancelarEdicionHorario,
    cargarAsignacionesDesdeDjango,
    cargarAsistenciasDesdeDjango,
    cargarCatalogosEU,
    cargarEmergenciasDesdeDjango,
    cargarEmpleadosDesdeDjango,
    cargarEmpresasDesdeDjango,
    cargarHorariosDesdeDjango,
    cargarOficinasDesdeDjango,
    cargarSubAreasDesdeDjango,
    cargarVacacionesDesdeDjango,
    cargarValidacionesDesdeDjango,
    casosValidacion,
    cerrarModalImportacion,
    cerrarSesion,
    claseBadgeRazon,
    clasificar2Marcas,
    clasificarDiaLibre,
    claveMinimo,
    confirmarImportacion,
    copiarAvisoEmergencia,
    crearSubArea,
    crearZip,
    datosReporteColaborador,
    desactivarEmpleado,
    descargarCSV,
    descargarFormatoEmergencias,
    descargarFormatoProgramacion,
    diasDelMesSel,
    editarEmpleado,
    editarHorario,
    eliminarMarcacionIndividual,
    emeSeleccionarPeriodo,
    empleadoPorNombreCompleto,
    empleadosProgramacion,
    escHtml,
    estadoConexion,
    evaluarAlertaRefrigerio,
    exportarExcel,
    exportarRecordMes,
    exportarReporteColaborador,
    fechaTablero,
    filaBase,
    filaColaborador,
    fmtHM,
    formatoEmergencias,
    franjasDeTitulo,
    generar52Semanas,
    guardarAsignacionDjango,
    guardarIdsEliminados,
    guardarMinimo,
    guardarNuevoEmpleado,
    guardarNuevoHorario,
    guardarSesion,
    guardarValidacion,
    headersAuth,
    horaAMin,
    hoyIsoLocal,
    importarEmergencias,
    importarFormatoProgramacion,
    imprimirReporteColaborador,
    infoDiaDesdeFecha,
    iniciarSesion,
    interpretarCeldaTurno,
    interpretarHojaEmergencias,
    irAValidar,
    jefaturasVisibles,
    leerListaDjango,
    leerMinimo,
    leerPerfilHuellero,
    leerSesionGuardada,
    leerTodoDjango,
    leerXlsx,
    mesProgramado,
    mesTardanzas,
    mesValidar,
    minutosDesde,
    minutosJornada,
    minutosTurno,
    mostrarEstadoTurnos,
    mostrarLogin,
    normTxt,
    obtenerHorarioEmp,
    obtenerRazonEmp,
    obtenerTurnoAsistencia,
    obtenerTurnoFecha,
    poblarFiltrosProgramacion,
    poblarFiltrosTardanzas,
    poblarFiltrosValidar,
    poblarSelectoresEmpresaYSede,
    poblarSubAreasForm,
    publicarEmergencias,
    puedeVerEmpleado,
    rangoRep06,
    rangoReporte,
    recalcularAsistencia,
    recalcularTodasAsistencias,
    registrosDelDiaTablero,
    renderizarEmergencias,
    renderizarMatrizSemanal,
    renderizarProgramacionMensual,
    renderizarReporteColaborador,
    renderizarTablaAsistencia,
    renderizarTablaEmpleados,
    renderizarTablaHorarios,
    renderizarTardanzas,
    renderizarTodo,
    renderizarValidaciones,
    reporteFaltas,
    reporteGeneral,
    reporteRefrigerio,
    reporteSobretiempo,
    reporteTardanzas,
    resumenPorColaborador,
    seleccionarKpi,
    semanasExcedidas,
    separarCSV,
    sincronizarDesdeApiJairo,
    subirTurnosLocalesPendientes,
    sumarResumenes,
    tarjetaSaldo,
    telefonosDe,
    textoAvisoEmergencia,
    textoVisibilidad,
    tooltipTardanzas,
    turnosEmergencia,
    urlHaciaApi,
    visibilidadSesion,
  });
}
