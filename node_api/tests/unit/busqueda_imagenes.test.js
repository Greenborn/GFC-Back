const { crearGestorBusquedaImagenes, textoBuscable } = require('../../utils/busqueda-imagenes');

// Una foto (image_id 1) está en dos concursos; la foto 2 en uno.
const crudas = [
    { id: 10, image_id: 1, title: 'Atardecer en el Río', code: '11_2026_5_PAIS_1', profile_id: 7, profile_name: 'María', profile_last_name: 'Pérez', section_id: 1, section_name: 'Naturaleza', contest_id: 5, contest_name: 'Concurso Otoño', contest_subtitle: null, judged: true, category_id: 3, category_name: 'Avanzado', prize: 'Oro' },
    { id: 11, image_id: 1, title: 'Atardecer en el Río', code: '11_2026_5_PAIS_1', profile_id: 7, profile_name: 'María', profile_last_name: 'Pérez', section_id: 2, section_name: 'Paisaje', contest_id: 6, contest_name: 'Concurso Primavera', contest_subtitle: null, judged: false, category_id: null, category_name: null, prize: null },
    { id: 12, image_id: 2, title: 'Ciudad de noche', code: '22_2026_5_URB_2', profile_id: 8, profile_name: 'Juan', profile_last_name: 'Gómez', section_id: 3, section_name: 'Urbano', contest_id: 5, contest_name: 'Concurso Otoño', contest_subtitle: null, judged: true, category_id: 4, category_name: 'Novel', prize: 'Plata' },
];

function crear() {
    let cargas = 0;
    const g = crearGestorBusquedaImagenes({
        cargarFilas: async () => { cargas++; return crudas.map(c => ({ ...c })); },
    });
    return { g, cargas: () => cargas };
}

describe('busqueda-imagenes', () => {
    it('el texto buscable sólo incluye lo que muestra el front', () => {
        const t = textoBuscable({ title: 'T', code: 'C', author: 'A B', section: 'S', contest_name: 'K', category_name: 'G', prize: 'Oro', fotoclub: 'Club' });
        expect(t).toBe('T C A B S K G');
    });

    it('no encuentra por premio ni por fotoclub', async () => {
        const { g } = crear();
        expect((await g.buscar({ termino: 'oro' })).total).toBe(0);
        expect((await g.buscar({ termino: 'club' })).total).toBe(0);
    });

    it('encuentra por título sin tildes, autor, sección, concurso y categoría', async () => {
        const { g } = crear();
        expect((await g.buscar({ termino: 'rio' })).total).toBe(1);
        expect((await g.buscar({ termino: 'maria perez' })).total).toBe(1);
        expect((await g.buscar({ termino: 'urbano' })).total).toBe(1);
        expect((await g.buscar({ termino: 'primavera' })).total).toBe(1);
        expect((await g.buscar({ termino: 'novel' })).total).toBe(1);
    });

    it('exige todas las palabras (AND)', async () => {
        const { g } = crear();
        expect((await g.buscar({ termino: 'maria gomez' })).total).toBe(0);
    });

    it('devuelve una fila por foto y muestra la fila que coincidió', async () => {
        const { g } = crear();
        const r = await g.buscar({ termino: 'primavera' });
        expect(r.filas.length).toBe(1);
        expect(r.filas[0].contest_id).toBe(6);
        expect(r.filas[0].section).toBe('Paisaje');
        const r2 = await g.buscar({ termino: 'atardecer' });
        expect(r2.total).toBe(1);
    });

    it('aplica filtros de concurso, sección, categoría, premio, autor y código', async () => {
        const { g } = crear();
        expect((await g.buscar({ filtros: { contestId: 5 } })).total).toBe(2);
        expect((await g.buscar({ filtros: { sectionIds: [3] } })).total).toBe(1);
        expect((await g.buscar({ filtros: { categoryIds: [3] } })).total).toBe(1);
        expect((await g.buscar({ filtros: { prizes: ['Plata'] } })).total).toBe(1);
        expect((await g.buscar({ filtros: { author: 'gomez' } })).total).toBe(1);
        expect((await g.buscar({ filtros: { code: '22_2026' } })).total).toBe(1);
    });

    it('ordena y pagina', async () => {
        const { g } = crear();
        const asc = await g.buscar({ sort: 'title', sortDir: 'asc' });
        expect(asc.filas.map(f => f.image_id)).toEqual([1, 2]);
        const desc = await g.buscar({ sort: 'title', sortDir: 'desc' });
        expect(desc.filas.map(f => f.image_id)).toEqual([2, 1]);
        const p2 = await g.buscar({ sort: 'title', page: 2, perPage: 1 });
        expect(p2.total).toBe(2);
        expect(p2.filas.map(f => f.image_id)).toEqual([2]);
    });

    it('no vence por tiempo: sólo se reconstruye al invalidar, y sin bloquear', async () => {
        const { g, cargas } = crear();
        await g.buscar({ termino: 'rio' });
        await g.buscar({ termino: 'rio' });
        expect(cargas()).toBe(1);
        g.invalidar();
        const r = await g.buscar({ termino: 'rio' }); // sirve el índice vigente
        expect(r.total).toBe(1);
        await new Promise(res => setTimeout(res, 5));
        expect(cargas()).toBe(2);
    });

    it('actualización parcial: recarga sólo lo afectado y no reconstruye todo', async () => {
        const pedidos = [];
        let datos = crudas.map(c => ({ ...c }));
        const g = crearGestorBusquedaImagenes({
            cargarFilas: async (crit) => {
                pedidos.push(crit || null);
                return crit && crit.image_id ? datos.filter(d => crit.image_id.includes(d.image_id)).map(d => ({ ...d })) : datos.map(d => ({ ...d }));
            },
        });
        await g.buscar({ termino: 'rio' });
        datos = datos.map(d => d.image_id === 2 ? { ...d, title: 'Puerto viejo' } : d);
        await g.actualizar({ image_id: 2 });
        expect((await g.buscar({ termino: 'puerto' })).total).toBe(1);
        expect((await g.buscar({ termino: 'ciudad' })).total).toBe(0);
        expect(pedidos.length).toBe(2);
        expect(pedidos[1]).toEqual({ image_id: [2] });
    });

    it('actualización parcial: una foto borrada sale del índice', async () => {
        let datos = crudas.map(c => ({ ...c }));
        const g = crearGestorBusquedaImagenes({
            cargarFilas: async (crit) => (crit && crit.image_id ? datos.filter(d => crit.image_id.includes(d.image_id)) : datos).map(d => ({ ...d })),
        });
        await g.buscar({ termino: 'rio' });
        datos = datos.filter(d => d.image_id !== 1);
        await g.actualizar({ image_id: 1 });
        expect((await g.buscar({ termino: 'atardecer' })).total).toBe(0);
        expect((await g.buscar({})).total).toBe(1);
    });

    it('si falla una actualización parcial, se reconstruye en segundo plano', async () => {
        let falla = true; let completas = 0;
        const g = crearGestorBusquedaImagenes({
            cargarFilas: async (crit) => {
                if (crit) { if (falla) throw new Error('db'); }
                else completas++;
                return crudas.map(c => ({ ...c }));
            },
        });
        await g.buscar({});
        await g.actualizar({ image_id: 1 });
        await g.buscar({});
        await new Promise(res => setTimeout(res, 5));
        expect(completas).toBe(2);
    });
});
