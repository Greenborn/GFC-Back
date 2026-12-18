// Índice de búsqueda en memoria por concurso juzgado.
//
// Un índice por contest_id, construido a partir de las filas de contest_result
// del concurso. Cada entrada se identifica por el id de contest_result y su texto
// buscable combina: título y código de la imagen, nombre y apellido del autor,
// nombre de la sección, nombre del fotoclub y premio.
//
// Se usa sólo para concursos juzgados (contest.judged = true) en el listado de
// contest_result. El resto de los filtros sigue en SQL.

const { crearBuscador, normalizar } = require('@greenborn/greenborn-busqueda-memoria');

// El paquete conserva la ñ; la búsqueda SQL (baseUnaccent) la reemplaza por n.
// Se normaliza igual para que "espana" encuentre "España" como antes.
function normalizarBusqueda(texto) {
  return normalizar(texto).replace(/ñ/g, 'n');
}

const TTL_POR_DEFECTO_MS = 10 * 60 * 1000;

// Campos (en orden) que forman el texto buscable de cada entrada.
function textoBuscable(fila) {
  return [
    fila.image_title,
    fila.image_code,
    fila.profile_name,
    fila.profile_last_name,
    fila.section_name,
    fila.fotoclub_name,
    fila.metric_prize,
  ].filter(Boolean).join(' ');
}

function crearBuscadorConcurso(filas) {
  const buscador = crearBuscador({
    clave: (it) => it.id,
    nombre: (it) => textoBuscable(it),
    precio: () => null, // sin precio: no se ordena por precio aquí
    normalizar: normalizarBusqueda,
  });
  buscador.reconstruir(filas);
  return buscador;
}

// Crea un gestor de índices. `cargarFilas(contestId)` devuelve una promesa con las
// filas de contest_result del concurso (ver `cargarFilasConcurso` más abajo).
function crearGestorIndicesBusqueda({ cargarFilas, ttlMs = TTL_POR_DEFECTO_MS, ahora = () => Date.now() }) {
  // contestId (string) -> { buscador, creado, promesa }
  const indices = new Map();

  function claveConcurso(contestId) {
    return String(Number(contestId));
  }

  // Devuelve el buscador del concurso, construyéndolo si falta o venció el TTL.
  async function obtenerBuscador(contestId) {
    const clave = claveConcurso(contestId);
    const entrada = indices.get(clave);
    if (entrada && entrada.buscador && ahora() - entrada.creado < ttlMs) {
      return entrada.buscador;
    }
    if (entrada && entrada.promesa) {
      return entrada.promesa;
    }
    const promesa = (async () => {
      const filas = await cargarFilas(Number(contestId));
      const buscador = crearBuscadorConcurso(filas);
      indices.set(clave, { buscador, creado: ahora(), promesa: null });
      return buscador;
    })();
    indices.set(clave, { buscador: null, creado: 0, promesa });
    try {
      return await promesa;
    } catch (err) {
      indices.delete(clave);
      throw err;
    }
  }

  // Ids de contest_result que coinciden con el término, ya rankeados.
  async function idsRankeados(contestId, termino) {
    const texto = String(termino || '').trim();
    if (!texto) return [];
    const buscador = await obtenerBuscador(contestId);
    return buscador.ranking(texto).map((r) => r.item.id);
  }

  // Invalida el índice de un concurso; se reconstruye en la próxima búsqueda.
  function invalidarConcurso(contestId) {
    indices.delete(claveConcurso(contestId));
  }

  function invalidarTodos() {
    indices.clear();
  }

  return { idsRankeados, invalidarConcurso, invalidarTodos, _indices: indices };
}

// Carga las filas de contest_result del concurso con los campos buscables.
function cargarFilasConcurso(knex) {
  return async (contestId) => knex('contest_result as cr')
    .where('cr.contest_id', contestId)
    .leftJoin('image as i', 'cr.image_id', 'i.id')
    .leftJoin('metric as m', 'cr.metric_id', 'm.id')
    .leftJoin('profile as p', 'i.profile_id', 'p.id')
    .leftJoin('section as s', 'cr.section_id', 's.id')
    .leftJoin('fotoclub as f', 'p.fotoclub_id', 'f.id')
    .select(
      'cr.id as id',
      'i.title as image_title',
      'i.code as image_code',
      'p.name as profile_name',
      'p.last_name as profile_last_name',
      's.name as section_name',
      'f.name as fotoclub_name',
      'm.prize as metric_prize'
    );
}

// Instancia por defecto para las rutas. Usa global.knex en el momento de la búsqueda.
const gestorPorDefecto = crearGestorIndicesBusqueda({
  cargarFilas: (contestId) => cargarFilasConcurso(global.knex)(contestId),
});

module.exports = {
  crearGestorIndicesBusqueda,
  cargarFilasConcurso,
  textoBuscable,
  idsRankeadosConcurso: gestorPorDefecto.idsRankeados,
  invalidarIndiceConcurso: gestorPorDefecto.invalidarConcurso,
  invalidarTodosLosIndices: gestorPorDefecto.invalidarTodos,
  TTL_POR_DEFECTO_MS,
};
