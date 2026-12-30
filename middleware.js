// Middleware de Vercel: solo actúa si se abre la app directo en *.vercel.app.
// En appsurgicorperu.com la API ya la resuelve el Worker de Cloudflare (/cloud → droplet) y esto no interviene.
// Reenvía las rutas de la API a BACKEND_URL (Vercel -> Settings -> Environment Variables).
import { next, rewrite } from '@vercel/functions';

export const config = {
  matcher: [
    '/api/:path*',
    '/HU_EmpleadoBiometrico/:path*',
    '/HU_RegistroAsistencia/:path*',
    '/HU_HorarioTurno/:path*',
    '/HU_AsignacionTurno/:path*',
    '/HU_ValidacionJornada/:path*',
    '/HU_SubArea/:path*',
    '/HU_CronogramaEmergencia/:path*',
    '/Empresa/:path*',
    '/EU_Area/:path*',
    '/EU_Puesto/:path*',
    '/EU_Oficina/:path*',
    '/users/:path*',
    '/groups/:path*',
    '/SolicitudVacaciones/:path*',
  ],
};

export default function middleware(request) {
  const backend = (process.env.BACKEND_URL || '').trim().replace(/\/+$/, '');
  if (!backend) return next();
  const url = new URL(request.url);
  return rewrite(new URL(url.pathname + url.search, backend));
}
