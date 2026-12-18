const express = require('express')
const router = express.Router()
const crypto = require('crypto')
const bcrypt = require('bcryptjs')
const sharp = require('sharp')
const fs = require('fs')
const path = require('path')
const { logAction } = require('../utils/log.js')
const { insertAndGetId } = require('../utils/db.js')
const { saveImageFromBase64, getMimeType } = require('../utils/images.js')
const Mailer = require('../controllers/mailer.js')
const writeProtection = require('../middleware/writeProtection.js')
const ssoService = require('../sso')
const eventosSgi = require('../utils/eventos_sgi.js')

const MAX_SESSIONS = 5
const MAX_RECOVERY_ATTEMPTS = 5

// El token de recuperación se guarda en password_reset_token (VARCHAR(100)) como "<sha256hex>:<intentos>"
// para no requerir una columna nueva de contador de intentos.
function hashRecoveryToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

async function validarCodigoRecuperacion(user, code) {
  const stored = user.password_reset_token;
  if (typeof stored !== 'string' || !user.pass_recovery_date) return false;

  const clearToken = () => global.knex('user')
    .where({ id: user.id })
    .update({ password_reset_token: null, pass_recovery_date: null });

  const ttl = Number(global.config.verify_code_time) || 180000;
  const timeDiff = Date.now() - new Date(user.pass_recovery_date).getTime();
  if (!(timeDiff >= 0 && timeDiff <= ttl)) {
    await clearToken();
    return false;
  }

  const [storedHash, attemptsStr] = stored.split(':');
  const attempts = Number(attemptsStr) || 0;
  if (attempts >= MAX_RECOVERY_ATTEMPTS) {
    await clearToken();
    return false;
  }

  const a = Buffer.from(hashRecoveryToken(code), 'hex');
  const b = Buffer.from(storedHash || '', 'hex');
  if (a.length === b.length && crypto.timingSafeEqual(a, b)) return true;

  // Intento fallido: incremento atómico (condicionado al valor leído) e invalidación al exceder el límite
  const nextAttempts = attempts + 1;
  if (nextAttempts >= MAX_RECOVERY_ATTEMPTS) {
    await clearToken();
  } else {
    await global.knex('user')
      .where({ id: user.id, password_reset_token: stored })
      .update({ password_reset_token: `${storedHash}:${nextAttempts}` });
  }
  return false;
}

router.post('/recupera_pass_new_pass', writeProtection, async (req, res) => {
  const email  = req.body?.email
  const code   = req.body?.code
  const pass_0 = req.body?.pass_0
  const pass_1 = req.body?.pass_1

  if (!email || !code || !pass_1 || !pass_0) {
    return res.status(400).json({ r: false, error: 'Falta de credenciales' });
  }

  try {
    if (pass_0 !== pass_1) {
      return res.status(200).json({ r: false });
    }
    
    const user = await global.knex('user').where({ 'email': email }).first();

    if (!user) {
      return res.status(200).json({ r: false });
    } else {
      if (user.status !== 1) {
        await logAction({ user }, 'recuperar contraseña - usuario inhabilitado', '{"email":"'+email+'"}');
        return res.status(200).json({ r: false });
      }
      if (!(await validarCodigoRecuperacion(user, code))) {
        return res.status(200).json({ r: false });
      }

      const saltRounds = 13
      let hashedPassword = bcrypt.hashSync(pass_0, saltRounds)
      // Forzar compatibilidad con PHP/Yii2 ($2y$ en vez de $2a$/$2b$)
      hashedPassword = hashedPassword.replace(/^\$2[abxy]\$/, '$2y$');
      
      await global.knex('user')
        .update({
          'password_hash': hashedPassword,
          'password_reset_token': null,
          'pass_recovery_date': null
        })
        .where({'id': user.id})

      return res.status(200).json({ r: true });
    }
  } catch (error) {
    console.error('Error en POST /auth/recupera_pass_new_pass:', error);
    return res.status(500).json({ r: false, error: 'Error interno del servidor' });
  }
})

router.post('/recupera_pass_confirm_code', async (req, res) => {
  const email = req.body?.email
  const code  = req.body?.code

  if (!email || !code) {
    return res.status(400).json({ r: false, error: 'Falta de credenciales' });
  }

  try {
    const user = await global.knex('user').where({ 'email': email }).first();

    if (!user) {
      return res.status(200).json({ r: false });
    } else {
      if (user.status !== 1) {
        await logAction({ user }, 'confirmar código - usuario inhabilitado', '{"email":"'+email+'"}');
        return res.status(200).json({ r: false });
      }
      if (!(await validarCodigoRecuperacion(user, code))) {
        return res.status(200).json({ r: false });
      }

      return res.status(200).json({ r: true });
    }
  } catch (error) {
    console.error('Error en POST /auth/recupera_pass_confirm_code:', error);
    return res.status(500).json({ r: false, error: 'Error interno del servidor' });
  }
})

router.post('/recupera_pass', writeProtection, async (req, res) => {
  const email = req.body?.email;

  if (!email) {
    return res.status(400).json({ r: false, error: 'Falta email' });
  }

  try {
    const user = await global.knex('user').where('email', email).first();

    if (!user) {
      return res.status(200).json({ r: true });
    } else {
      if (user.status !== 1) {
        const AHORA = new Date()
        await logAction({ user }, 'recuperar contraseña - usuario inhabilitado', '{"email":"'+email+'"}');
        return res.status(200).json({ r: true });
      }
      const TOKEN_RECUPERA_PASS = crypto.randomBytes(32).toString('hex');
      const AHORA = new Date()

      let proms_arr = []
      proms_arr.push( logAction({ user }, 'recuperar contraseña', '{"email":"'+email+'"}') )
      proms_arr.push( global.knex('user')
        .update({
          'password_reset_token': `${hashRecoveryToken(TOKEN_RECUPERA_PASS)}:0`,
          'pass_recovery_date':  AHORA
        })
        .where({'id': user.id})
      )
      const email_data = {
        html: `
          <div class="password-reset">
            Hola ${user.username},<br><br>
            
            A continuación se adjunta código de verificación solicitado para recuperación de contraseña:<br>
            <h1><b>${TOKEN_RECUPERA_PASS}</b></h1>
            <div style="font-size:10px;">Este mensaje es enviado automáticamente, por favor no lo responda </div>
          </div>
        `,
        text: `Hola ${user.username} \n\nA continuación se adjunta código de verificación solicitado para recuperación de contraseña: ${TOKEN_RECUPERA_PASS}`,
        to: user.email,
        from: 'auth.gfc@greenborn.com.ar',
        subject: '[Grupo Fotográfico Centro] Código de verificación'
      }
      proms_arr.push( Mailer.sendEmail(email_data) )
      let proms_res = await Promise.all(proms_arr)
      if (proms_res){
        console.log(proms_res)
        return res.status(200).json({ r: true });
      } else 
        return res.status(200).json({ r: false, error: 'Error interno del servidor' });
    }

  } catch (error) {
    console.error('Error en POST /auth/recupera_pass:', error);
    return res.status(500).json({ r: false, error: 'Error interno del servidor' });
  }
});

router.post('/login', async (req, res) => {
  const { username, password } = req.body;

  if (!username || !password) {
    return res.status(400).json({ r: false, error: 'Falta de credenciales' });
  }

  try {
    const user = await global.knex('user')
                  .select(['user.*', 'role.type as role_name'])
                  .join('role', 'user.role_id', 'role.id')  
                  .where('username', username).first();

    if (!user) {
      await logAction({ user: null }, 'usuario no encontrado', '{"user":"'+username+'"}');
      return res.status(401).json({ r: false, error: 'Usuario o Contraseña Incorrecta' });
    }

    if (typeof user.password_hash !== 'string') {
      return res.status(401).json({ r: false, error: 'Usuario o Contraseña Incorrecta' });
    }
    const isValidPassword = bcrypt.compareSync(password, user.password_hash);

    if (!isValidPassword) {
      await logAction({ user }, 'contraseña incorrecta', '{"user":"'+username+'"}');
      return res.status(401).json({ r: false, error: 'Usuario o Contraseña Incorrecta' });
    }
    if (user.status !== 1) {
      await logAction({ user }, 'login - usuario inhabilitado', '{"user":"'+username+'"}');
      return res.status(403).json({ r: false, error: 'Usuario inhabilitado' });
    }
    await logAction({ user }, 'login - '+username);

    const profile = await global.knex('profile').where('id', user?.profile_id).first();
    // Si el usuario y la contraseña son válidos, creamos una sesión
    req.session.user = user;
    const token = crypto.randomBytes(32).toString('hex');
    req.session.token = token;
    req.session.profile = profile;

    // Guardar el token (user_tokens si existe, sino legacy access_token)
    try {
      await global.knex('user_tokens').insert({
        user_id: user.id,
        token: token,
        created_at: new Date(),
        expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000),
        ip_address: req.ip,
        user_agent: req.headers['user-agent'] || null
      });

      // Limitar a MAX_SESSIONS concurrentes: eliminar la más vieja si excede
      const activeCount = await global.knex('user_tokens')
        .where({ user_id: user.id, is_active: true })
        .count('id as count')
        .first();

      if (Number(activeCount.count) > MAX_SESSIONS) {
        const oldest = await global.knex('user_tokens')
          .where({ user_id: user.id, is_active: true })
          .orderByRaw('COALESCE(last_used_at, created_at) ASC')
          .first();
        if (oldest) {
          await global.knex('user_tokens').where({ id: oldest.id }).del();
        }
      }
    } catch (_) {
      await global.knex('user')
        .update({ access_token: token })
        .where({ id: user.id });
    }

    await new Promise((resolve, reject) => {
      req.session.save(err => {
        if (err) reject(err);
        else resolve();
      });
    });

    res.status(200).send({ 
      r: true, 
      status: true,
      username: user.username,
      id: user.id,
      roleId: user.role_id,
      roleType: user.role_name,
      profile: profile, 
      token: token, 
      message: 'Login exitoso' 
    });
    return
  } catch (error) {
    console.error('Error en POST /auth/login:', error);
    return res.status(500).json({ r: false, error: 'Error interno del servidor' });
  }
});

router.post('/cerrar_sesion', async (req, res) => {
  try {
    const authHeader = req.headers['authorization'];
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const bearerToken = authHeader.replace('Bearer ', '');
      try {
        await global.knex('user_tokens').where({ token: bearerToken }).del();
      } catch (_) {
        await global.knex('user').where({ access_token: bearerToken }).update({ access_token: null });
      }
      // Descarta también la sesión SSO cacheada para ese token
      ssoService.invalidateSsoSession(bearerToken);
    }
    req.session.destroy((err) => {
      if (err) {
        console.error('Error al cerrar sesión:', err);
        return res.status(500).send({ error: 'Error interno del servidor' });
      }
      return res.json({ stat: true, text: 'Sesión cerrada' });
    });
  } catch (error) {
    console.error('Error en POST /cerrar_sesion:', error);
    return res.status(500).json({ error: 'Error interno del servidor' });
  }
});

router.get('/session', async (req, res) => {
  try {
    if (req.session.user) {
      return res.json({ stat: true, profile: req.session.profile });
    } else {
      return res.json({ stat: false, error: 'No hay sesión activa' });
    }
  } catch (error) {
    console.error(error);
    return res.status(500).json({ stat: false, error: 'Error interno del servidor' });
  }
});

// Códigos del SSO que indican que la sesión ya no existe o expiró
const SSO_SESSION_CERRADA = ['SESSION_EXPIRED', 'SESSION_NOT_FOUND'];

async function verificarTokenSSO(req, unique_id) {
  const authHeader = req.headers['authorization'];
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return { error: 'Token SSO requerido' };
  }
  if (!unique_id) {
    return { error: 'unique_id requerido para registro SSO' };
  }

  const token = authHeader.replace('Bearer ', '');
  try {
    const verifyRes = await ssoService.verifySsoToken(token, unique_id);
    if (!verifyRes.data?.success || !verifyRes.data?.data?.valid) {
      // Sesión cerrada en el SSO: el cliente debe volver a iniciar sesión
      if (SSO_SESSION_CERRADA.includes(verifyRes.data?.error)) {
        return { error: 'Sesión SSO cerrada', require_reauth: true };
      }
      return { error: 'Token SSO inválido' };
    }
    return { token, user: verifyRes.data.data.user };
  } catch (ssoErr) {
    const ssoBody = ssoErr.response?.data;
    console.error(`[Register] Error SSO: ${JSON.stringify(ssoBody) || ssoErr.message}`);
    if (SSO_SESSION_CERRADA.includes(ssoBody?.error)) {
      return { error: 'Sesión SSO cerrada', require_reauth: true };
    }
    return { error: 'Token SSO inválido' };
  }
}

async function guardarImagenPerfil(profileId, img_perfil_b64, knexClient = global.knex) {
  if (img_perfil_b64 && typeof img_perfil_b64 === 'string') {
    try {
      const result = await saveImageFromBase64(img_perfil_b64);
      if (result) {
        await knexClient('profile').where({ id: profileId }).update({ img_url: result.url });
      }
    } catch (imgErr) {
      console.error('[Register] Error al procesar img_perfil_b64:', imgErr.message);
    }
  }
}

async function usernameEnUso(username, excludeUserId = null, knexClient = global.knex) {
  if (!username) return false;
  let query = knexClient('user').whereRaw('LOWER(username) = ?', [String(username).toLowerCase()]);
  if (excludeUserId !== null) query = query.andWhereNot({ id: excludeUserId });
  const row = await query.first();
  return !!row;
}

async function asegurarUsernameUnico(base, excludeUserId = null, knexClient = global.knex) {
  const candidato = (base || 'usuario').slice(0, 20);
  if (!(await usernameEnUso(candidato, excludeUserId, knexClient))) return candidato;
  for (let i = 2; i <= 99; i++) {
    const next = `${candidato}${i}`.slice(0, 20);
    if (!(await usernameEnUso(next, excludeUserId, knexClient))) return next;
  }
  return `${candidato}${Date.now() % 1000}`;
}

router.post('/register', writeProtection, async (req, res) => {
  const { email: emailBody, username, password, name, last_name, fotoclub_id, sso, unique_id, img_perfil_b64, profile_completed } = req.body;
  const dni = req.body.dni ? String(req.body.dni).replace(/\D/g, '') : req.body.dni;

  if (!emailBody) {
    return res.status(400).json({ success: false, message: 'Email es requerido' });
  }

  try {
    // La identidad (email) se toma del token SSO, nunca del body
    let email = emailBody;
    if (sso) {
      const verif = await verificarTokenSSO(req, unique_id);
      if (verif.error) {
        return res.status(401).json({ success: false, message: verif.error, ...(verif.require_reauth && { require_reauth: true }) });
      }
      const ssoEmail = verif.user?.email;
      // Respuesta del SSO sin email: se pide reautenticación
      if (!ssoEmail) {
        return res.status(401).json({ success: false, message: 'La sesión SSO no tiene email', require_reauth: true });
      }
      if (String(ssoEmail).toLowerCase() !== String(emailBody).toLowerCase()) {
        return res.status(403).json({ success: false, message: 'El email no coincide con el de la sesión SSO' });
      }
      email = ssoEmail;
    }

    const resultado = await global.knex.transaction(async (trx) => {
      const existing = await trx('user').whereRaw('LOWER(email) = ?', [String(email).toLowerCase()]).first();

      // Si la cuenta ya existe pero no completó el perfil, se actualizan sus datos.
      if (existing) {
        // Solo se puede completar una cuenta existente con prueba de propiedad del email (token SSO verificado)
        if (!existing.profile_completed && sso) {
          const updateData = {
            name,
            last_name: last_name || '',
            dni,
            fotoclub_id: fotoclub_id || null
          };
          await trx('profile').where({ id: existing.profile_id }).update(updateData);
          await guardarImagenPerfil(existing.profile_id, img_perfil_b64, trx);

          const userUpdate = { profile_completed: true };
          if (username) {
            if (await usernameEnUso(username, existing.id, trx)) {
              return { status: 409, body: { success: false, message: 'El nombre de usuario ya está en uso' } };
            }
            userUpdate.username = username;
          }
          if (password) {
            const saltRounds = 13;
            let hashedPassword = bcrypt.hashSync(password, saltRounds);
            hashedPassword = hashedPassword.replace(/^\$2[abxy]\$/, '$2y$');
            userUpdate.password_hash = hashedPassword;
          }
          await trx('user').where({ id: existing.id }).update(userUpdate);

          const updatedUser = await trx('user').where({ id: existing.id }).first();
          await logAction({ user: { id: existing.id } }, 'registro - actualización perfil', JSON.stringify({ email, username }));
          const { password_hash, access_token, password_reset_token, sign_up_verif_code, sign_up_verif_token, updated_at, ...safeUser } = updatedUser;
          return { status: 200, body: { success: true, message: 'Perfil actualizado exitosamente', user: safeUser } };
        }
        return { status: 409, body: { success: false, message: 'El email ya está registrado' } };
      }

      const finalUsername = await asegurarUsernameUnico(username || (name ? String(name).trim() : email.split('@')[0]), null, trx);
      const profileId = await insertAndGetId(trx, 'profile', {
        name: name || finalUsername,
        last_name: last_name || '',
        dni: dni || null,
        fotoclub_id: fotoclub_id || null
      });

      await guardarImagenPerfil(profileId, img_perfil_b64, trx);

      let userData = {
        username: finalUsername,
        email,
        role_id: 3,
        profile_id: profileId,
        profile_completed: !!profile_completed,
        created_at: new Date().toISOString()
      };

      if (sso) {
        userData.status = 1;
      } else {
        if (!password) {
          return { status: 400, body: { success: false, message: 'Contraseña requerida para registro regular' } };
        }
        const saltRounds = 13;
        let hashedPassword = bcrypt.hashSync(password, saltRounds);
        hashedPassword = hashedPassword.replace(/^\$2[abxy]\$/, '$2y$');
        userData.password_hash = hashedPassword;
        userData.sign_up_verif_code = crypto.randomBytes(32).toString('hex').slice(0, 6);
        userData.sign_up_verif_token = crypto.randomBytes(32).toString('hex');
        userData.status = 0;
      }

      const userId = await insertAndGetId(trx, 'user', userData);
      const newUser = await trx('user').where({ id: userId }).first();

      await logAction({ user: { id: userId } }, `registro - ${sso ? 'SSO' : 'email'}`, JSON.stringify({ email, username: finalUsername }));

      const { password_hash, access_token, password_reset_token, sign_up_verif_code, sign_up_verif_token, updated_at, ...safeUser } = newUser;

      return {
        status: 201,
        body: {
          success: true,
          message: sso
            ? 'Usuario registrado exitosamente'
            : 'Usuario registrado. Verifica tu email para activar la cuenta.',
          user: safeUser
        }
      };
    });

    if (resultado.status === 201) eventosSgi.usuarioRegistrado(sso ? 'sso' : 'email');
    return res.status(resultado.status).json(resultado.body);
  } catch (error) {
    console.error('[Register] Error:', error);
    return res.status(500).json({ success: false, message: 'Error interno del servidor' });
  }
});

router.get('/profile-completion', async (req, res) => {
  const unique_id = req.query?.unique_id;
  const verif = await verificarTokenSSO(req, unique_id);
  if (verif.error) {
    return res.status(401).json({ success: false, message: verif.error, ...(verif.require_reauth && { require_reauth: true }) });
  }

  const ssoEmail = verif.user?.email;
  if (!ssoEmail) {
    return res.status(401).json({ success: false, message: 'Email de sesión no disponible', require_reauth: true });
  }

  try {
    const localUser = await global.knex('user').where({ email: ssoEmail }).first();
    if (!localUser) {
      return res.json({ success: true, exists: false, completed: false });
    }
    return res.json({ success: true, exists: true, completed: !!localUser.profile_completed });
  } catch (error) {
    console.error('[Profile-completion] Error:', error);
    return res.status(500).json({ success: false, message: 'Error interno del servidor' });
  }
});

router.get('/check-username', async (req, res) => {
  const username = req.query?.username;
  if (!username) {
    return res.status(400).json({ success: false, message: 'username es requerido' });
  }
  try {
    const exists = await usernameEnUso(username);
    return res.json({ success: true, exists });
  } catch (error) {
    console.error('[Check-username] Error:', error);
    return res.status(500).json({ success: false, message: 'Error interno del servidor' });
  }
});

module.exports = router;
module.exports.validarCodigoRecuperacion = validarCodigoRecuperacion;
module.exports.hashRecoveryToken = hashRecoveryToken;
