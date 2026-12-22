/**
 * Prueba de fotos del año por temporada, sin base de datos ni servidor (knex simulado).
 * Uso: node test/test_foto_del_anio_temporadas.js
 * Requiere las dependencias instaladas en node_api/.
 */

const assert = require('assert');
const path = require('path');

const API = path.join(__dirname, '..', 'node_api');

// Stub del log de operaciones para no encolar inserts
const logPath = require.resolve(path.join(API, 'utils', 'log.js'));
require.cache[logPath] = {
    id: logPath,
    filename: logPath,
    loaded: true,
    exports: { logAction: async () => {} }
};

// Knex simulado en memoria, solo con las operaciones que usan estos endpoints
function crearKnex(tablas) {
    const knex = (tabla) => {
        const filtros = [];
        const ordenes = [];
        const filas = () => (tablas[tabla] || []).filter(f => filtros.every(fn => fn(f)));
        const resolver = () => filas()
            .sort((a, b) => {
                for (const [col, dir] of ordenes) {
                    if (a[col] !== b[col]) return (a[col] > b[col] ? 1 : -1) * (dir === 'desc' ? -1 : 1);
                }
                return 0;
            })
            .map(f => ({ ...f }));
        const q = {
            where(col, valor) { filtros.push(f => String(f[col]) === String(valor)); return q; },
            andWhere(col, valor) { return q.where(col, valor); },
            whereIn(col, valores) { filtros.push(f => valores.includes(f[col])); return q; },
            orderBy(col, dir = 'asc') { ordenes.push([col, dir]); return q; },
            select() { return q; },
            first() { return Promise.resolve(resolver()[0]); },
            del() {
                const borrar = new Set(filas());
                tablas[tabla] = tablas[tabla].filter(f => !borrar.has(f));
                return Promise.resolve(borrar.size);
            },
            insert(nuevas) {
                let id = Math.max(0, ...tablas[tabla].map(f => f.id));
                tablas[tabla].push(...[].concat(nuevas).map(f => ({ id: ++id, ...f })));
                return Promise.resolve([id]);
            },
            then(ok, error) { return Promise.resolve(resolver()).then(ok, error); }
        };
        return q;
    };
    knex.transaction = async (fn) => fn(knex);
    return knex;
}

function crearRes() {
    const res = {
        statusCode: 200,
        body: null,
        status(c) { res.statusCode = c; return res; },
        json(b) { res.body = b; return res; }
    };
    return res;
}

const filaAnterior = (id, orden, temporada) => ({
    id, id_foto: 900 + id, puesto: `Puesto ${orden}`, orden, temporada,
    nombre_obra: `Obra ${id}`, nombre_autor: 'Autor', url_imagen: `img${id}.jpg`
});

const tablas = {
    // Desordenadas a propósito para verificar el ordenamiento
    foto_del_anio: [filaAnterior(1, 2, 2024), filaAnterior(2, 2, 2025), filaAnterior(3, 1, 2024), filaAnterior(4, 1, 2025)],
    contests_records: [
        { id: 1, type: 'FOTO_DEL_ANIO', temporada: 2025, url: 'video2025' },
        { id: 2, type: 'CONCURSO', temporada: 2024, url: 'no-corresponde' }
    ],
    // 7 imágenes para 8 puestos: la 101 es elegida por jurado y público
    image: [101, 102, 103, 104, 105, 106, 107].map(id => ({
        id, code: `cod_${id}`, title: `Título ${id}`, profile_id: 1, url: `${id}.jpg`
    })),
    contest_result: [101, 102, 103, 104, 105, 106, 107].map(id => ({ image_id: id, contest_id: 10 })),
    contest: [{ id: 10, end_date: '2026-11-30T12:00:00Z' }],
    profile: [{ id: 1, name: 'Ana', last_name: 'Pérez' }],
    thumbnail: [{ id: 1, image_id: 101, url: 'thumb101.jpg' }]
};

global.knex = crearKnex(tablas);
global.config = {};

const router = require(path.join(API, 'routes', 'contestresult.js'));
const controller = require(path.join(API, 'controllers', 'foto_del_anio.js'));
const getFotos = router.stack
    .find(l => l.route && l.route.path === '/foto-del-anio' && l.route.methods.get)
    .route.stack.slice(-1)[0].handle;

async function listar() {
    const res = crearRes();
    await getFotos({}, res);
    assert.strictEqual(res.statusCode, 200);
    return res.body;
}

async function cargar() {
    const archivo = id => ({ archivos: [`cod_${id}.jpg`] });
    const categoria = (a, b, c) => ({
        subdirectorios: {
            sub_seccion: { subdirectorios: { eleccion_jurado: archivo(a) } },
            color: { subdirectorios: { eleccion_jurado: archivo(b) } },
            monocromo: { subdirectorios: { eleccion_jurado: archivo(c) } }
        }
    });
    const res = crearRes();
    await controller.registrarFotosDelAnio({
        user: { id: 1, username: 'admin' },
        body: {
            raiz: 'Fotos del año 2026',
            directorios: {
                eleccion_jurado: archivo(101),
                eleccion_publico: archivo(101),
                primera: categoria(102, 103, 104),
                estimulo: categoria(105, 106, 107)
            }
        }
    }, res);
    assert.strictEqual(res.statusCode, 200, JSON.stringify(res.body));
    assert.deepStrictEqual(res.body.data, { temporada: 2026, cantidad_fotos: 8 });
}

async function main() {
    // GET con varias temporadas
    let datos = await listar();
    assert.deepStrictEqual(datos.map(t => t.temporada), [2025, 2024]);
    assert.deepStrictEqual(datos.map(t => t.items.map(i => i.id)), [[4, 2], [3, 1]]);
    assert.deepStrictEqual(datos.map(t => t.url_grabacion), ['video2025', null]);
    console.log('OK  GET devuelve varias temporadas');
    const anteriores = datos;

    // Carga 2026 con la misma foto en jurado y público
    await cargar();
    datos = await listar();
    assert.deepStrictEqual(datos.map(t => t.temporada), [2026, 2025, 2024]);
    assert.deepStrictEqual(datos.slice(1), anteriores);
    const [jurado, publico] = datos[0].items;
    assert.strictEqual(datos[0].items.length, 8);
    assert.deepStrictEqual([jurado.id_foto, publico.id_foto], [101, 101]);
    assert.deepStrictEqual([jurado.orden, publico.orden], [1, 2]);
    assert.notStrictEqual(jurado.puesto, publico.puesto);
    assert.strictEqual(jurado.thumbnails.length, 1);
    assert.deepStrictEqual(publico.thumbnails, jurado.thumbnails);
    console.log('OK  POST con la misma foto en jurado y público conserva las temporadas anteriores');

    // Volver a cargar la misma temporada no duplica filas
    await cargar();
    datos = await listar();
    assert.deepStrictEqual(datos.map(t => t.items.length), [8, 2, 2]);
    console.log('OK  recargar 2026 reemplaza solo esa temporada');

    // Sin datos
    tablas.foto_del_anio = [];
    assert.deepStrictEqual(await listar(), []);
    console.log('OK  GET sin datos devuelve un arreglo vacío');
}

main()
    .then(() => process.exit(0))
    .catch(error => {
        console.error(error);
        process.exit(1);
    });
