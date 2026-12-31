// Copia en este navegador de los catálogos que casi no cambian (empresas, sedes, jefaturas, puestos, sub-áreas
// y turnos). Vence a los 7 días o al pulsar "Actualizar catálogos" en la cabecera.
// Aquí NO van colaboradores ni marcaciones: tienen DNI y datos personales, y las PC son compartidas.
const PREFIJO = 'huellero_catalogo_v1_';
const VALIDEZ_MS = 7 * 24 * 60 * 60 * 1000;

export function leerDeCache(nombre) {
  try {
    const { datos, expira } = JSON.parse(localStorage.getItem(PREFIJO + nombre)) || {};
    const ahora = Date.now();
    // Una fecha de vencimiento demasiado lejana indica que el reloj de la PC estuvo mal
    const vigente = expira > ahora && expira <= ahora + VALIDEZ_MS;
    return vigente && Array.isArray(datos) && datos.length ? datos : null;
  } catch (e) {
    return null;
  }
}

export function guardarEnCache(nombre, datos) {
  if (!Array.isArray(datos) || !datos.length) return; // una respuesta vacía no se guarda por 7 días
  try {
    localStorage.setItem(PREFIJO + nombre, JSON.stringify({ datos, expira: Date.now() + VALIDEZ_MS }));
  } catch (e) { /* navegador sin espacio o sin localStorage: se sigue pidiendo a Django */ }
}
