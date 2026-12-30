// Producción: la app se abre en appsurgicorperu.com/app_huellero/ (Worker de Cloudflare → Vercel)
// y la API está en el mismo dominio, en /cloud (Worker → droplet, datos en Supabase).
export const environment = {
  production: true,
  apiUrl: '/cloud',
};
