// Producción: la app se abre en appsurgicorperu.com/app_huellero/ (Worker de Cloudflare → Vercel)
// y la API está en el mismo dominio (Worker → IIS). Vacía = mismo dominio desde el que se abre.
export const environment = {
  production: true,
  apiUrl: '',
};
