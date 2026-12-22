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
            where(col, valor) {
                for (const [c, v] of Object.entries(typeof col === 'object' ? col : { [col]: valor })) {
                    filtros.push(f => String(f[c]) === String(v));
                }
                return q;
            },
            andWhere(col, valor) { return q.where(col, valor); },
            whereIn(col, valores) { filtros.push(f => valores.includes(f[col])); return q; },
            orderBy(col, dir = 'asc') { ordenes.push([col, dir]); return q; },
            select() { return q; },
            first() { return Promise.resolve(resolver()[0]); },
            update(cambios) {
                const afectadas = new Set(filas());
                tablas[tabla].forEach(f => { if (afectadas.has(f)) Object.assign(f, cambios); });
                return Promise.resolve(afectadas.size);
            },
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

    // Fotos sueltas (sin carpetas por categoría), con nombres en formato viejo y nuevo
    const sueltas = [
        ['primera', 'Sub Sección', '1111_2026_57_Sub Sección_201.jpg'],
        ['primera', 'Color', '2222_2026_56_Color_202.jpg'],
        ['primera', 'Monocromo', '3333_2026_72_monocromo_203.jpg'],
        ['estimulo', 'Sub Sección', '4444_2026_68_sub_seccion_204.jpg'],
        ['estimulo', 'Color', '5555_2026_70_color_205.jpg'],
        ['estimulo', 'Monocromo', '6666_2026_75_monocromo_206.jpg']
    ];
    const idsCategoria = { primera: 1, estimulo: 2 };
    const idsSeccion = { 'Sub Sección': 1, Color: 2, Monocromo: 3 };
    tablas.category = [{ id: 1, name: 'Primera' }, { id: 2, name: 'Estímulo' }];
    tablas.section = Object.entries(idsSeccion).map(([name, id]) => ({ id, name }));
    tablas.profile_contest = [];
    sueltas.forEach(([categoria, seccion, archivo], i) => {
        const id = 201 + i;
        const contest_id = Number(archivo.split('_')[2]);
        // El código de la 201 difiere del nombre del archivo: se ubica por id y concurso
        const code = id === 201 ? '1111_2026_57_sub_seccion_201' : archivo.replace('.jpg', '');
        tablas.image.push({ id, code, title: `Título ${id}`, profile_id: id, url: `${id}.jpg` });
        tablas.profile.push({ id, name: 'N', last_name: 'A' });
        tablas.contest.push({ id: contest_id, end_date: '2026-11-30T12:00:00Z' });
        tablas.contest_result.push({ image_id: id, contest_id, section_id: idsSeccion[seccion] });
        tablas.profile_contest.push({ profile_id: id, contest_id, category_id: idsCategoria[categoria] });
    });
    const cargarSueltas = async (archivos, directorios = {}) => {
        const res = crearRes();
        await controller.registrarFotosDelAnio({ user: { id: 1, username: 'admin' }, body: { raiz: 'FOTOS DEL AÑO 2026', directorios, archivos } }, res);
        return res;
    };
    const nombres = sueltas.map(f => f[2]).reverse();

    let res = await cargarSueltas(nombres);
    assert.strictEqual(res.body.success, true, res.body.error);
    assert.match(res.body.message, /Falta la Fotografía del Año de jurado y público/);
    datos = await listar();
    assert.deepStrictEqual(datos[0].items.map(i => [i.orden, i.id_foto]), [[3, 201], [4, 202], [5, 203], [6, 204], [7, 205], [8, 206]]);
    console.log('OK  POST acepta fotos sueltas y las ubica por categoría y sección');

    const general = { archivos: [sueltas[1][2]] };
    res = await cargarSueltas(nombres, { eleccion_jurado: general, eleccion_publico: general });
    assert.strictEqual(res.body.success, true, res.body.error);
    datos = await listar();
    assert.deepStrictEqual(datos[0].items.map(i => i.orden), [1, 2, 3, 4, 5, 6, 7, 8]);
    assert.deepStrictEqual(datos[0].items.slice(0, 2).map(i => i.id_foto), [202, 202]);
    console.log('OK  POST fotos sueltas con carpetas de elección de jurado y público');

    res = await cargarSueltas(nombres.slice(1));
    assert.match(res.body.error, /Faltan fotografías para/);
    assert.strictEqual((await listar())[0].items.length, 8);
    console.log('OK  POST fotos sueltas incompletas no modifica lo cargado');

    // Edición: orden, elecciones y video
    const editar = async (temporada, body) => {
        const r = crearRes();
        await controller.editarTemporada({ user: { id: 1, username: 'admin' }, params: { temporada }, body }, r);
        return r;
    };
    const previas = (await listar()).filter(t => t.temporada < 2026);
    const actuales = (await listar())[0].items;
    const items = actuales.map(f => ({ id: f.id, eleccion_jurado: true, eleccion_publico: true })).reverse();

    let edicion = await editar('2026', { items, url_grabacion: 'https://drive.google.com/file/d/abc/view' });
    assert.strictEqual(edicion.statusCode, 200, edicion.body.message);
    assert.deepStrictEqual(edicion.body.data.items.map(i => i.id), items.map(i => i.id));
    assert.ok(edicion.body.data.items.every(i => i.puesto.endsWith(' - Elección Jurado y Elección Público')));
    assert.strictEqual(edicion.body.data.url_grabacion, 'https://drive.google.com/file/d/abc/view');
    assert.deepStrictEqual((await listar()).filter(t => t.temporada < 2026), previas);

    edicion = await editar('2026', { items: items.map(i => ({ ...i, eleccion_publico: false })), url_grabacion: '' });
    assert.ok(edicion.body.data.items.every(i => i.puesto.endsWith(' - Elección Jurado')));
    assert.strictEqual(edicion.body.data.url_grabacion, null);
    console.log('OK  PUT guarda orden, elecciones y video');

    assert.strictEqual((await editar('2025', { items: [] })).statusCode, 400);
    assert.strictEqual((await editar('2026', { items: items.slice(1) })).statusCode, 400);
    assert.deepStrictEqual((await listar()).filter(t => t.temporada < 2026), previas);
    console.log('OK  PUT rechaza temporadas cerradas y listas incompletas');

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
