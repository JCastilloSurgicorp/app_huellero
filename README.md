# app_huellero · Control de Asistencia (Huellero RRHH)

Front de la app de asistencia del Grupo Corporativo Surgicorp, en Angular 19 + Tailwind.
Se publica en Vercel y se abre en `https://appsurgicorperu.com/app_huellero/`.
El Worker de Cloudflare manda esa ruta a Vercel y las rutas de la API al backend Django.

> **Este repositorio es público.** No subas Excel, CSV, respaldos, DNIs, nombres de usuario ni
> contraseñas. El `.gitignore` bloquea los formatos más comunes, pero la responsabilidad es de quien sube.
> Los permisos de cada usuario están en Django, no en el código (ver *Permisos*).

## Desarrollo

Requisitos: Node 20.12 o superior.

```bash
cp .env.example .env      # BACKEND_URL = API Django a usar (local o servidor)
npm install
npm start                 # http://localhost:4200/app_huellero/
```

`npm start` reenvía las rutas de la API (`/api/`, `/HU_*`, `/Empresa`, `/EU_*`, `/users`,
`/SolicitudVacaciones`) a `BACKEND_URL` (ver `proxy.conf.js`).

## Build y despliegue

```bash
npm run build             # dist/app_huellero/browser
```

Vercel usa `vercel.json`: corre `npm run build`, publica `dist/app_huellero/browser` y sirve la app
tanto en `/` como en `/app_huellero/`. Cada push a `main` se despliega solo.

Variable opcional en Vercel: `BACKEND_URL`. Solo sirve para abrir la app directo en `*.vercel.app`:
`middleware.js` reenvía la API a esa URL. En el dominio oficial no se usa.

## Estructura

```
src/app/
  app.component.*            Página principal: arma las secciones
  layout/                    Cabecera, navegación, login, modal de importación, reglas
  pestanas/<pestaña>/        Una carpeta por pestaña (dashboard, empleados, horarios, asignacion,
                             tardanzas, validar, emergencias, reportes)
  pestanas/roles/            Pestaña 9 · Roles: ya en fase 2 (servicio + signals, sin legacy)
  legacy/huellero-legacy.js  Lógica de la app (fase 1, ver abajo)
src/environments/            apiUrl por entorno (vacía = mismo dominio)
```

### Fase 1 (actual) y fase 2

En la fase 1 cada sección ya es un componente con su plantilla y Tailwind se compila en el build.
La lógica sigue siendo el script original: `legacy/huellero-legacy.js` trabaja directo sobre el
DOM, y las plantillas lo llaman con `onclick` y `onchange`. Por eso funciona igual que el HTML anterior.

En la fase 2 hay que pasar cada pestaña a Angular de verdad: servicios para la API, signals y
bindings en las plantillas. Se hace una pestaña a la vez, y lo de esa pestaña se va quitando de
`huellero-legacy.js`.

Reglas mientras dure la fase 1:
- No uses `{`, `}` ni `@` en las plantillas: Angular los interpreta. Usa `&#123;`, `&#125;` y `&#64;`.
- Si agregas una función que se llama desde una plantilla, agrégala también al `Object.assign(window, …)`
  del final de `huellero-legacy.js`.

## Carga de datos y caché

Al entrar, la app pide todo a la vez y en páginas de 1000 filas (`&top=1000`).

- **Catálogos** (`Empresa`, `EU_*`, `HU_SubArea` y los tipos de validación): se guardan 7 días en `localStorage`
  (`src/app/legacy/cache-catalogos.js`). El botón **Actualizar catálogos** los vuelve a leer antes de ese plazo.
- **Turnos** (`HU_HorarioTurno`): también se guardan, pero se piden siempre, porque una hora vieja calcularía mal
  las tardanzas. La copia solo cubre la espera o un fallo.
- **Colaboradores y movimientos**: nunca se guardan en el navegador (tienen DNI). Los trae **Actualizar datos**.
- **Vacaciones**: `GET /SolicitudVacaciones/aprobadas/`. Si el servidor no tiene esa ruta usa el listado completo.

## Permisos (Django)

Al iniciar sesión, el front consulta `GET /HU_EmpleadoBiometrico/me/`. Responde según el colaborador
vinculado al usuario (`HU_EmpleadoBiometrico.usuario_id`):

| Campo | Valores | Efecto |
|---|---|---|
| `tipo_usuario` | `NORMAL`, `ADMIN`, `EMERGENCIAS` | `ADMIN` ve y edita todo. `EMERGENCIAS` puede publicar el cronograma de la pestaña 8. |
| `jefaturas_visibles` | EU Áreas | Si tiene alguna, ve esas jefaturas en lugar de la de su usuario. |

También son administradores los usuarios del área Recursos Humanos o Gerencia y los de puesto Gerente.

Para quien no tiene ficha en el huellero (no marca), el rol se da con **grupos de Django** del usuario:

| Grupo | Efecto |
|---|---|
| `Huellero Admin` | Igual que `ADMIN`: ve y edita todo. |
| `Huellero Emergencias` | Igual que `EMERGENCIAS`: puede publicar el cronograma de la pestaña 8. |

El front lee los grupos con `GET /users/<id>/` y `GET /groups/`. El cambio se ve al volver a iniciar sesión.

Se asignan desde la pestaña **9. Roles** (solo administradores): crea los grupos que falten y agrega o
quita usuarios de `Huellero`, `Huellero Admin` y `Huellero Emergencias`. Al guardar vuelve a leer al
usuario y conserva sus grupos de otras aplicaciones. Necesita permisos de Django para ver y cambiar
grupos y usuarios (`auth.view_group`, `auth.add_group`, `auth.view_user`, `auth.change_user`).
Esos dos campos solo los puede cambiar un usuario staff (`is_staff`) o un `ADMIN` del Huellero,
desde el admin de Django o la API.

El usuario además necesita el grupo **Huellero** en Django para leer los datos.
