const { crearGestorIndicesBusqueda, textoBuscable } = require('../../utils/busqueda-concurso');

const filas = [
    { id: 10, image_title: 'Atardecer en el Río', image_code: '1234_2026_5_PAIS_77', profile_name: 'María', profile_last_name: 'Pérez', section_name: 'Naturaleza', fotoclub_name: 'Club Norte', metric_prize: 'Oro' },
    { id: 11, image_title: 'Ciudad de noche', image_code: '1234_2026_5_URBANO_78', profile_name: 'Juan', profile_last_name: 'Gómez', section_name: 'Urbano', fotoclub_name: 'Club Sur', metric_prize: 'Plata' },
    { id: 12, image_title: 'Montaña nevada', image_code: '9999_2026_5_PAIS_80', profile_name: 'Ana', profile_last_name: 'Pérez', section_name: 'Naturaleza', fotoclub_name: null, metric_prize: null }
];

function crearGestorDePrueba(contenido = filas) {
    let llamadas = 0;
    const gestor = crearGestorIndicesBusqueda({
        cargarFilas: async () => { llamadas++; return contenido.slice(); },
        ttlMs: 60 * 1000,
        ahora: () => reloj.t,
    });
    const reloj = { t: 0 };
    return { gestor, reloj, llamadas: () => llamadas, contenido };
}

describe('busqueda-concurso: texto buscable', () => {
    it('concatena título, código, autor, sección, fotoclub y premio, omitiendo nulos', () => {
        expect(textoBuscable(filas[2])).toBe('Montaña nevada 9999_2026_5_PAIS_80 Ana Pérez Naturaleza');
    });
});

describe('busqueda-concurso: búsqueda', () => {
    it('busca sin tildes, en minúsculas y con ñ equivalente a n', async () => {
        const { gestor } = crearGestorDePrueba([...filas, { id: 13, image_title: 'España', image_code: 'X', profile_name: 'Luis', profile_last_name: 'Ñu', section_name: null, fotoclub_name: null, metric_prize: null }]);
        expect(await gestor.idsRankeados(1, 'MONTANA')).toEqual([12]);
        expect(await gestor.idsRankeados(1, 'espana')).toEqual([13]);
        expect(await gestor.idsRankeados(1, 'nu')).toEqual([13]);
        expect(await gestor.idsRankeados(1, 'rio')).toEqual([10]);
    });

    it('AND por palabras: exige todas las palabras en el grupo 1 y ordena por coincidencias', async () => {
        const { gestor } = crearGestorDePrueba();
        // "perez naturaleza" coincide con 10 y 12 (ambas palabras)
        const ids = await gestor.idsRankeados(1, 'perez naturaleza');
        expect(ids.sort()).toEqual([10, 12]);
        // "perez gomez" no tiene ninguna entrada con ambas: se incluyen las que tienen alguna (OR como grupo 2)
        const or = await gestor.idsRankeados(1, 'perez gomez');
        expect(or.sort()).toEqual([10, 11, 12]);
    });

    it('código con guion bajo: busca cada segmento del código', async () => {
        const { gestor } = crearGestorDePrueba();
        // "_" se normaliza como separador: el código 1234_2026_5_PAIS_77 matchea por sus partes
        // 10 y 11 tienen "1234"; 12 sólo coincide por "2026" (grupo 2, después)
        expect(await gestor.idsRankeados(1, '1234_2026')).toEqual([10, 11, 12]);
        expect(await gestor.idsRankeados(1, 'URBANO_78')).toEqual([11]);
    });

    it('término vacío no devuelve ids', async () => {
        const { gestor } = crearGestorDePrueba();
        expect(await gestor.idsRankeados(1, '   ')).toEqual([]);
    });

    it('reutiliza el índice mientras no venza el TTL', async () => {
        const { gestor, llamadas } = crearGestorDePrueba();
        await gestor.idsRankeados(1, 'pais');
        await gestor.idsRankeados(1, 'pais');
        expect(llamadas()).toBe(1);
    });
});

describe('busqueda-concurso: invalidación', () => {
    it('invalidarConcurso reconstruye el índice con datos nuevos', async () => {
        const datos = { valor: filas.slice() };
        const gestor = crearGestorIndicesBusqueda({
            cargarFilas: async () => datos.valor.slice(),
            ttlMs: 60 * 1000,
            ahora: () => 0,
        });
        expect(await gestor.idsRankeados(1, 'montana')).toEqual([12]);
        datos.valor = [{ ...filas[0], id: 20, image_title: 'Montaña azul' }];
        // Sin invalidar, sigue el índice anterior
        expect(await gestor.idsRankeados(1, 'montana')).toEqual([12]);
        gestor.invalidarConcurso(1);
        expect(await gestor.idsRankeados(1, 'montana')).toEqual([20]);
    });

    it('invalidarConcurso sólo afecta al concurso indicado', async () => {
        let llamadas = 0;
        const gestor = crearGestorIndicesBusqueda({
            cargarFilas: async () => { llamadas++; return filas.slice(); },
            ttlMs: 60 * 1000,
            ahora: () => 0,
        });
        await gestor.idsRankeados(1, 'pais');
        await gestor.idsRankeados(2, 'pais');
        gestor.invalidarConcurso(1);
        await gestor.idsRankeados(1, 'pais');
        await gestor.idsRankeados(2, 'pais');
        expect(llamadas).toBe(3);
    });

    it('invalidarTodos vacía todos los índices', async () => {
        let llamadas = 0;
        const gestor = crearGestorIndicesBusqueda({
            cargarFilas: async () => { llamadas++; return filas.slice(); },
            ttlMs: 60 * 1000,
            ahora: () => 0,
        });
        await gestor.idsRankeados(1, 'pais');
        await gestor.idsRankeados(2, 'pais');
        gestor.invalidarTodos();
        await gestor.idsRankeados(1, 'pais');
        expect(llamadas).toBe(3);
    });

    it('vence por TTL y reconstruye', async () => {
        let llamadas = 0;
        const reloj = { t: 0 };
        const gestor = crearGestorIndicesBusqueda({
            cargarFilas: async () => { llamadas++; return filas.slice(); },
            ttlMs: 10 * 60 * 1000,
            ahora: () => reloj.t,
        });
        await gestor.idsRankeados(1, 'pais');
        reloj.t = 9 * 60 * 1000;
        await gestor.idsRankeados(1, 'pais');
        expect(llamadas).toBe(1);
        reloj.t = 11 * 60 * 1000;
        await gestor.idsRankeados(1, 'pais');
        expect(llamadas).toBe(2);
    });

    it('si la carga falla no deja un índice a medias', async () => {
        let fallar = true;
        const gestor = crearGestorIndicesBusqueda({
            cargarFilas: async () => { if (fallar) throw new Error('db caída'); return filas.slice(); },
            ttlMs: 60 * 1000,
            ahora: () => 0,
        });
        await expect(gestor.idsRankeados(1, 'pais')).toRejects();
        fallar = false;
        expect(await gestor.idsRankeados(1, 'pais')).toEqual([10, 12]);
    });
});
