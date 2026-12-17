// Proxy de `npm start`: las rutas de la API van al backend Django (BACKEND_URL del .env).
const fs = require('fs');

if (fs.existsSync('.env')) process.loadEnvFile('.env');
const target = (process.env.BACKEND_URL || 'http://localhost:8000').trim().replace(/\/+$/, '');
console.log(`[proxy] API -> ${target}`);

module.exports = [
  {
    context: ['/api/', '/HU_', '/Empresa', '/EU_', '/users', '/groups', '/SolicitudVacaciones'],
    target,
    secure: false,
    changeOrigin: true,
  },
];
