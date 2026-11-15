// Columnas de la tabla `user` que pueden devolverse en expansiones (expand=user,
// expand=profile.user). Es una lista blanca: nunca incluir password_hash,
// password_reset_token, sign_up_verif_*, access_token ni ningún token.
const SAFE_USER_COLUMNS = ['id', 'username', 'role_id', 'status', 'profile_id'];

// Solo para la expansión de profile-contest: mínimo necesario (V-49).
const MINIMAL_USER_COLUMNS = ['id', 'username', 'profile_id'];

function isAdminOrDelegate(requester) {
  if (!requester) return false;
  const role = String(requester.role_id);
  return role === '1' || role === '2';
}

// Devuelve la lista de columnas seguras; el email solo se agrega para admin o delegado.
function getSafeUserColumns(requester, baseColumns = SAFE_USER_COLUMNS) {
  return isAdminOrDelegate(requester) ? baseColumns.concat('email') : baseColumns.slice();
}

module.exports = { SAFE_USER_COLUMNS, MINIMAL_USER_COLUMNS, getSafeUserColumns, isAdminOrDelegate };
