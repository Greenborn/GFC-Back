// Índice de búsqueda en memoria para la búsqueda general de fotografías
// (GET /api/images/search).
//
// Una entrada por fila de contest_result (una foto puede estar en varios concursos).
// El texto buscable contiene SOLO lo que el front muestra en cada tarjeta:
// título, código, autor, sección, concurso y categoría. Premio y fotoclub no se
// buscan (no se ven); el premio sólo sirve como filtro.
//
// Los filtros, el orden y la paginación se aplican en memoria sobre las entradas.
// Si una foto tiene varias entradas, se muestra la primera que cumple búsqueda y
// filtros, de modo que concurso/sección/categoría mostrados son los que coincidieron.
//
// Actualización sin bloqueos:
//  - actualizar(criterio): recarga SOLO las entradas afectadas (por foto, perfil,
//    sección, concurso, etc.) y las reemplaza en el índice. No hay reconstrucción total.
//    Se ejecuta en segundo plano; las búsquedas no esperan.
//  - No hay vencimiento por tiempo: el índice sólo se invalida por un cambio.
//  - Reconstrucción total: sólo la primera vez (el índice no existe) o si una
//    actualización parcial falló (invalidar()). En ese caso se sigue sirviendo el
//    índice vigente y se reconstruye en segundo plano.
//  - Limitación: los cambios hechos por otro proceso (por ejemplo
//    commands/regenerar_codigos.js) no llegan hasta reiniciar el servidor o hasta
//    la próxima invalidación.

const { crearBuscador, normalizar } = require('@greenborn/greenborn-busqueda-memoria');

// El paquete conserva la ñ; la búsqueda por defecto la trata como n.
function normalizarBusqueda(texto) {
  return normalizar(texto).replace(/ñ/g, 'n');
}

// Para comparar códigos y autores como texto corrido (conserva guiones bajos).
function plano(texto) {
  return String(texto || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function textoBuscable(fila) {
  return [fila.title, fila.code, fila.author, fila.section, fila.contest_name, fila.category_name]
    .filter(Boolean)
    .join(' ');
}

// Prepara una fila cruda: agrega los campos normalizados usados para filtrar y ordenar.
function prepararFila(fila) {
  const autor = `${fila.profile_name || ''} ${fila.profile_last_name || ''}`.trim();
  return {
    id: fila.id == null ? null : Number(fila.id),
    image_id: fila.image_id == null ? null : Number(fila.image_id),
    contest_id: fila.contest_id == null ? null : Number(fila.contest_id),
    contest_name: fila.contest_name || null,
    contest_subtitle: fila.contest_subtitle || null,
    judged: fila.judged === true || fila.judged === 1 || fila.judged === 't',
    section_id: fila.section_id == null ? null : Number(fila.section_id),
    section: fila.section_name || null,
    profile_id: fila.profile_id == null ? null : Number(fila.profile_id),
    author: autor,
    category_id: fila.category_id ? Number(fila.category_id) : null,
    category_name: fila.category_name || null,
    prize: fila.prize || null,
    metric_id: fila.metric_id == null ? null : Number(fila.metric_id),
    title: fila.title || '',
    code: fila.code || '',
    _titulo: plano(fila.title),
    _codigo: plano(fila.code),
    _autor: plano(autor),
  };
}

function crearBuscadorImagenes(filas) {
  const buscador = crearBuscador({
    clave: (it) => it.id,
    nombre: (it) => textoBuscable(it),
    precio: () => null,
    normalizar: normalizarBusqueda,
    // Orden estable al empatar la relevancia: código, luego clave.
    desempatar: (a, b) => (a._codigo < b._codigo ? -1 : a._codigo > b._codigo ? 1 : 0),
  });
  buscador.reconstruir(filas);
  return buscador;
}

function comparadorPor(campo, sentido) {
  return (a, b) => {
    if (a[campo] !== b[campo]) return (a[campo] < b[campo] ? -1 : 1) * sentido;
    return (a.image_id - b.image_id) * sentido;
  };
}

// Campos del criterio de actualización parcial -> campo de la fila en memoria.
const CAMPOS_CRITERIO = {
  image_id: 'image_id',
  profile_id: 'profile_id',
  section_id: 'section_id',
  contest_id: 'contest_id',
  category_id: 'category_id',
  metric_id: 'metric_id',
  cr_id: 'id',
};

function normalizarCriterio(criterio) {
  const out = {};
  for (const [k, v] of Object.entries(criterio || {})) {
    if (!CAMPOS_CRITERIO[k] || v == null) continue;
    const lista = (Array.isArray(v) ? v : [v]).map(Number).filter(Number.isFinite);
    if (lista.length) out[k] = lista;
  }
  return out;
}

// `cargarFilas(criterio)` devuelve una promesa con las filas crudas; sin criterio carga todo.
function crearGestorBusquedaImagenes({ cargarFilas }) {
  let estado = null;      // { filas: Map(id -> fila), buscador, desactualizado }
  let construyendo = null; // reconstrucción total en curso
  let cola = Promise.resolve(); // serializa las actualizaciones parciales
  let generacion = 0;     // sube cuando se reemplaza el índice entero

  function armar(filasPrep) {
    const filas = new Map(filasPrep.map((f) => [f.id, f]));
    return { filas, buscador: crearBuscadorImagenes([...filas.values()]), desactualizado: false };
  }

  // Reconstrucción total. Devuelve la promesa; quien no la necesite no la espera.
  function reconstruir() {
    if (construyendo) return construyendo;
    const actual = (async () => {
      const crudas = await cargarFilas();
      const nuevo = armar(crudas.map(prepararFila));
      estado = nuevo;
      generacion++;
      return nuevo;
    })();
    construyendo = actual;
    const limpiar = () => { if (construyendo === actual) construyendo = null; };
    actual.then(limpiar, limpiar);
    return actual;
  }

  // La primera vez se espera; si quedó desactualizado se sirve el vigente y se refresca aparte.
  async function obtener() {
    if (!estado) return reconstruir();
    if (estado.desactualizado) {
      reconstruir().catch(() => { /* se reintenta en la próxima búsqueda */ });
    }
    return estado;
  }

  // Recarga sólo lo que corresponde al criterio y reemplaza esas entradas.
  // Nunca rechaza: ante un error deja el índice como está y lo marca vencido.
  function actualizar(criterio) {
    const crit = normalizarCriterio(criterio);
    if (Object.keys(crit).length === 0) return Promise.resolve();
    const tarea = cola.then(async () => {
      if (!estado) return; // aún no hay índice: se cargará completo en la primera búsqueda
      const gen = generacion;
      const crudas = await cargarFilas(crit);
      if (gen !== generacion || !estado) return; // un reemplazo total ya trajo datos nuevos
      const { filas, buscador } = estado;
      const coincide = (f) => Object.entries(crit).every(([k, lista]) => lista.includes(f[CAMPOS_CRITERIO[k]]));
      for (const f of [...filas.values()]) {
        if (coincide(f)) { filas.delete(f.id); buscador.eliminar(f.id); }
      }
      for (const cruda of crudas) {
        const f = prepararFila(cruda);
        filas.set(f.id, f);
        buscador.agregar(f);
      }
    }).catch(() => {
      if (estado) estado.desactualizado = true; // refresco total en segundo plano
    });
    cola = tarea;
    return tarea;
  }

  // Invalida todo el índice: se sigue sirviendo y se reconstruye en segundo plano.
  function invalidar() {
    if (estado) estado.desactualizado = true;
  }

  // filtros: { contestId, profileId, sectionIds[], categoryIds[], prizes[], author, code }
  // Devuelve { total, filas } con una fila por foto (ya paginada).
  async function buscar({ termino = '', filtros = {}, sort = '', sortDir = 'asc', page = 1, perPage = 10 } = {}) {
    const { filas: mapa, buscador } = await obtener();
    const texto = String(termino || '').trim();

    // Sólo grupo 1: la entrada contiene todas las palabras del término.
    const candidatas = texto
      ? buscador.ranking(texto).filter((r) => r.grupo === 1).map((r) => r.item)
      : [...mapa.values()];

    const sectionIds = new Set(filtros.sectionIds || []);
    const categoryIds = new Set(filtros.categoryIds || []);
    const prizes = new Set(filtros.prizes || []);
    const autor = plano(filtros.author);
    const codigo = plano(filtros.code);

    const filtradas = candidatas.filter((f) => {
      if (filtros.contestId && f.contest_id !== filtros.contestId) return false;
      if (filtros.profileId && f.profile_id !== filtros.profileId) return false;
      if (sectionIds.size && !sectionIds.has(f.section_id)) return false;
      if (categoryIds.size && !categoryIds.has(f.category_id)) return false;
      if (prizes.size && !prizes.has(f.prize)) return false;
      if (autor && !f._autor.includes(autor)) return false;
      if (codigo && !f._codigo.includes(codigo)) return false;
      return true;
    });

    // Una fila por foto: la primera según el orden de relevancia.
    const vistas = new Set();
    const unicas = [];
    for (const f of filtradas) {
      if (vistas.has(f.image_id)) continue;
      vistas.add(f.image_id);
      unicas.push(f);
    }

    const sentido = sortDir === 'desc' ? -1 : 1;
    if (sort === 'title') unicas.sort(comparadorPor('_titulo', sentido));
    else if (sort === 'author') unicas.sort(comparadorPor('_autor', sentido));
    else if (sort === 'code') unicas.sort(comparadorPor('_codigo', sentido));
    else if (!texto) unicas.sort(comparadorPor('_codigo', sentido)); // sin término: por código
    // con término y sin orden explícito se conserva la relevancia

    const desde = (Math.max(1, page) - 1) * perPage;
    return { total: unicas.length, filas: unicas.slice(desde, desde + perPage) };
  }

  return { buscar, actualizar, invalidar, _estado: () => estado, _esperar: () => cola };
}

// Filas crudas: una por contest_result, con los textos mostrados en el front.
const COLUMNAS_SQL = {
  image_id: 'i.id',
  profile_id: 'i.profile_id',
  section_id: 'cr.section_id',
  contest_id: 'cr.contest_id',
  category_id: 'pc.category_id',
  metric_id: 'cr.metric_id',
  cr_id: 'cr.id',
};

function cargarFilasImagenes(knex) {
  return async (criterio) => {
    let q = consultaBase(knex);
    for (const [k, lista] of Object.entries(criterio || {})) {
      if (COLUMNAS_SQL[k]) q = q.whereIn(COLUMNAS_SQL[k], lista);
    }
    return q;
  };
}

function consultaBase(knex) {
  return knex('contest_result as cr')
    .join('image as i', 'cr.image_id', 'i.id')
    .leftJoin('metric as m', 'cr.metric_id', 'm.id')
    .leftJoin('profile as p', 'i.profile_id', 'p.id')
    .leftJoin('section as s', 'cr.section_id', 's.id')
    .leftJoin('contest as c', 'cr.contest_id', 'c.id')
    .leftJoin('profile_contest as pc', function () {
      this.on('pc.profile_id', '=', 'p.id').andOn('pc.contest_id', '=', 'c.id');
    })
    .leftJoin('category as cat', 'pc.category_id', 'cat.id')
    .select(
      'cr.id as id',
      'i.id as image_id',
      'i.title as title',
      'i.code as code',
      'i.profile_id as profile_id',
      'p.name as profile_name',
      'p.last_name as profile_last_name',
      'cr.section_id as section_id',
      's.name as section_name',
      'c.id as contest_id',
      'c.name as contest_name',
      'c.sub_title as contest_subtitle',
      'c.judged as judged',
      'cat.id as category_id',
      'cat.name as category_name',
      'cr.metric_id as metric_id',
      'm.prize as prize'
    );
}

const gestorPorDefecto = crearGestorBusquedaImagenes({
  cargarFilas: (criterio) => cargarFilasImagenes(global.knex)(criterio),
});

module.exports = {
  crearGestorBusquedaImagenes,
  cargarFilasImagenes,
  textoBuscable,
  buscarImagenes: gestorPorDefecto.buscar,
  actualizarIndiceImagenes: gestorPorDefecto.actualizar,
  invalidarIndiceImagenes: gestorPorDefecto.invalidar,
};
