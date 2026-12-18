const { createSsoAuth } = require('@greenborn/express-greenborn-sso-back');

// La creación de usuarios/perfiles queda EXCLUSIVAMENTE en el flujo de registro
// (POST /auth/register). Esta función solo retorna el usuario local existente por
// email (sin crearlo), para que el middleware del socket autentique/linkee al
// usuario ya registrado y no genere filas duplicadas en cada login SSO.
// Si el email no está registrado se lanza SSO_USER_NOT_LINKED: el paquete responde
// 403 y así nunca llega una petición con req.user null a las rutas.
async function createUserFromSso(ssoUser, ctx) {
  const email = ssoUser?.email;
  if (!email || !ctx?.knex) {
    const error = new Error('El usuario del SSO no tiene email');
    error.code = 'SSO_USER_NOT_LINKED';
    throw error;
  }
  const user = await ctx.knex(ctx.tables.user)
    .whereRaw('LOWER(email) = ?', [String(email).toLowerCase()])
    .first();
  if (!user) {
    const error = new Error('El email no está registrado en la aplicación');
    error.code = 'SSO_USER_NOT_LINKED';
    throw error;
  }
  return user;
}

const sso = createSsoAuth({
  knex: global.knex,
  ssoBaseUrl: process.env.URL_AUTH_SERVICE || 'https://auth.greenborn.com.ar',
  ssoRoleMap: process.env.SSO_ROLE_MAP,
  defaultRoleId: 3,
  createUserFromSso,
  logger: {
    error: (...args) => console.error(...args),
    warn: (...args) => console.warn(...args),
    log: (...args) => console.log(...args)
  }
});

module.exports = sso;
