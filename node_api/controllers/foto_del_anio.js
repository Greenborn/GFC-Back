const { logAction } = require('../utils/log.js');
const { sanitizarNombreSeccion } = require('../utils/strings.js');

// Puestos de la foto del año. Los de categoría indican categoría y sección (normalizadas).
const PUESTOS = [
    { ruta: 'directorios.eleccion_jurado.archivos[0]', puesto: 'Fotografía del Año - Elección Jurado', orden: 1 },
    { ruta: 'directorios.eleccion_publico.archivos[0]', puesto: 'Fotografía del Año - Elección Público', orden: 2 },
    { categoria: 'primera', seccion: 'sub_seccion', puesto: 'Fotografía del Año Primera - Subsección - Elección Jurado', orden: 3 },
    { categoria: 'primera', seccion: 'color', puesto: 'Fotografía del Año Primera - Color - Elección Jurado', orden: 4 },
    { categoria: 'primera', seccion: 'monocromo', puesto: 'Fotografía del Año Primera - Monocromo - Elección Jurado', orden: 5 },
    { categoria: 'estimulo', seccion: 'sub_seccion', puesto: 'Fotografía del Año Estímulo - Subsección - Elección Jurado', orden: 6 },
    { categoria: 'estimulo', seccion: 'color', puesto: 'Fotografía del Año Estímulo - Color - Elección Jurado', orden: 7 },
    { categoria: 'estimulo', seccion: 'monocromo', puesto: 'Fotografía del Año Estímulo - Monocromo - Elección Jurado', orden: 8 }
].map(p => p.categoria
    ? { ...p, ruta: `directorios.${p.categoria}.subdirectorios.${p.seccion}.subdirectorios.eleccion_jurado.archivos[0]` }
    : p);

// Las temporadas anteriores a esta quedaron cerradas y no se pueden editar.
const PRIMERA_TEMPORADA_EDITABLE = 2026;

/** Rearma el texto del puesto según las distinciones marcadas, conservando categoría y sección. */
function armarPuesto(puesto, jurado, publico) {
    const base = puesto.replace(/ - Elección (Jurado|Público)( y Elección Público)?$/, '');
    const elecciones = [jurado && 'Elección Jurado', publico && 'Elección Público'].filter(Boolean);
    return elecciones.length ? `${base} - ${elecciones.join(' y ')}` : base;
}

const sinExtension = nombre => nombre.replace(/\.[^.]+$/, '');

/**
 * Busca la imagen de cada nombre de archivo. Primero por código exacto y, si no está,
 * por el id de imagen y de concurso que trae el nombre ([nro]_[año]_[concurso]_[seccion]_[id]),
 * para tolerar diferencias en la forma de escribir la sección.
 */
async function buscarImagenes(trx, nombres) {
    const columnas = ['id', 'code', 'title', 'profile_id', 'url'];
    const codigos = [...new Set(nombres.map(sinExtension))];
    const porCodigo = await trx('image').whereIn('code', codigos).select(columnas);
    const mapa = new Map();
    const noEncontrados = [];

    for (const codigo of codigos) {
        let imagen = porCodigo.find(img => img.code === codigo);
        const partes = codigo.match(/^\d+_\d{4}_(\d+)_.+_(\d+)$/);
        if (!imagen && partes) {
            const [, contestId, imageId] = partes.map(Number);
            const resultado = await trx('contest_result').where({ image_id: imageId, contest_id: contestId }).first();
            if (resultado) {
                imagen = await trx('image').where({ id: imageId }).select(columnas).first();
            }
        }
        if (imagen) mapa.set(codigo, imagen);
        else noEncontrados.push(codigo);
    }

    if (noEncontrados.length) {
        throw new Error(`Fotografías no encontradas en la base de datos: ${noEncontrados.join(', ')}`);
    }
    return mapa;
}

/**
 * Formato de fotos sueltas: determina el puesto de cada una según la categoría
 * en la que se inscribió su autor y la sección en la que participó.
 */
async function clasificarSueltas(trx, nombres, mapaImagenes, resultados) {
    const asignadas = new Map();

    for (const nombreArchivo of nombres) {
        const imagen = mapaImagenes.get(sinExtension(nombreArchivo));
        const resultado = resultados.find(r => r.image_id === imagen.id);
        const inscripcion = await trx('profile_contest')
            .where({ profile_id: imagen.profile_id, contest_id: resultado.contest_id })
            .first();
        const categoria = inscripcion && await trx('category').where({ id: inscripcion.category_id }).first();
        const seccion = await trx('section').where({ id: resultado.section_id }).first();
        const puesto = PUESTOS.find(p => p.categoria
            && p.categoria === sanitizarNombreSeccion(categoria?.name)
            && p.seccion === sanitizarNombreSeccion(seccion?.name));

        if (!puesto) {
            throw new Error(`No se pudo ubicar ${nombreArchivo} (categoría: ${categoria?.name ?? 'sin inscripción'}, sección: ${seccion?.name ?? 'sin sección'})`);
        }
        if (asignadas.has(puesto.orden)) {
            throw new Error(`Hay dos fotografías para "${puesto.puesto}": ${asignadas.get(puesto.orden).nombreArchivo} y ${nombreArchivo}`);
        }
        asignadas.set(puesto.orden, { nombreArchivo, puesto: puesto.puesto, orden: puesto.orden });
    }

    const faltantes = PUESTOS.filter(p => p.categoria && !asignadas.has(p.orden));
    if (faltantes.length) {
        throw new Error(`Faltan fotografías para: ${faltantes.map(p => p.puesto).join('; ')}`);
    }
    return [...asignadas.values()];
}

/**
 * Obtiene un valor de un objeto usando una ruta tipo dot notation
 * Ej: "directorios.eleccion_jurado.archivos[0]"
 */
function obtenerValorPorRuta(objeto, ruta) {
    const partes = ruta.split('.');
    let valor = objeto;

    for (const parte of partes) {
        // Manejar acceso a arrays: "archivos[0]"
        const match = parte.match(/^(\w+)\[(\d+)\]$/);
        if (match) {
            const [, nombrePropiedad, indice] = match;
            valor = valor?.[nombrePropiedad]?.[parseInt(indice)];
        } else {
            valor = valor?.[parte];
        }

        if (valor === undefined || valor === null) {
            return null;
        }
    }

    return valor;
}

class FotoDelAnioController {
    
    /**
     * Registra o actualiza las fotos del año para una temporada específica
     * Procesa estructura jerárquica de directorios con fotografías seleccionadas
     * Si ya existen fotos para la temporada, las sobreescribe
     */
    async registrarFotosDelAnio(req, res) {
        try {
            const { raiz, directorios } = req.body;

            // Validación de entrada
            if (!raiz || !directorios) {
                return res.status(400).json({
                    success: false,
                    message: 'Se requiere raiz y directorios'
                });
            }

            // Formato con carpetas (primera/estimulo) o fotos sueltas en la raíz.
            // En fotos sueltas, las carpetas de elección jurado/público son opcionales.
            const sueltas = (req.body.archivos ?? []).filter(a => /\.(jpe?g|png)$/i.test(a));
            const formatoSuelto = !directorios.primera && !directorios.estimulo && sueltas.length > 0;

            const fotosExtraidas = [];
            const erroresValidacion = [];

            for (const { ruta, puesto, orden, categoria } of PUESTOS) {
                if (formatoSuelto && categoria) continue;

                const nombreArchivo = obtenerValorPorRuta(req.body, ruta);
                if (nombreArchivo) {
                    fotosExtraidas.push({ nombreArchivo, puesto, orden });
                } else if (!formatoSuelto) {
                    erroresValidacion.push(`No se encontró fotografía en: ${ruta}`);
                }
            }

            if (!formatoSuelto && fotosExtraidas.length !== PUESTOS.length) {
                return res.status(400).json({
                    success: false,
                    message: `Se requieren exactamente 8 fotografías, se encontraron ${fotosExtraidas.length}`,
                    errores: erroresValidacion
                });
            }
            const sinEleccionGeneral = formatoSuelto && fotosExtraidas.length === 0;

            // Usar transacción para garantizar consistencia
            const resultado = await global.knex.transaction(async (trx) => {
                const nombres = [...fotosExtraidas.map(f => f.nombreArchivo), ...(formatoSuelto ? sueltas : [])];
                const mapaImagenes = await buscarImagenes(trx, nombres);
                const imagenes = [...new Map([...mapaImagenes.values()].map(img => [img.id, img])).values()];

                // Obtener IDs de imágenes
                const imageIds = imagenes.map(img => img.id);

                // Buscar en contest_result
                const contestResults = await trx('contest_result')
                    .whereIn('image_id', imageIds)
                    .select('image_id', 'contest_id', 'section_id');

                // Validar que todas las imágenes tengan contest_result
                const imageIdsSinResultado = imageIds.filter(id => !contestResults.some(cr => cr.image_id === id));
                if (imageIdsSinResultado.length) {
                    throw new Error(`Fotografías sin resultados de concurso: ${imageIdsSinResultado.join(', ')}`);
                }

                if (formatoSuelto) {
                    fotosExtraidas.push(...await clasificarSueltas(trx, sueltas, mapaImagenes, contestResults));
                    fotosExtraidas.sort((a, b) => a.orden - b.orden);
                }

                // Obtener IDs de concursos
                const contestIds = [...new Set(contestResults.map(cr => cr.contest_id))];

                // Obtener información de los concursos
                const concursos = await trx('contest')
                    .whereIn('id', contestIds)
                    .select('id', 'end_date');

                // Validar que todos los concursos pertenezcan a la misma temporada
                const anios = concursos.map(c => new Date(c.end_date).getFullYear());
                const aniosUnicos = [...new Set(anios)];
                
                if (aniosUnicos.length !== 1) {
                    throw new Error(`Las fotografías pertenecen a diferentes temporadas: ${aniosUnicos.join(', ')}`);
                }

                const temporada = aniosUnicos[0];

                // Obtener IDs de perfiles únicos
                const profileIds = [...new Set(imagenes.map(img => img.profile_id))];

                // Obtener información de autores
                const perfiles = await trx('profile')
                    .whereIn('id', profileIds)
                    .select('id', 'name', 'last_name');

                // Crear mapa de profile_id a nombre completo
                const mapaPerfiles = {};
                perfiles.forEach(perfil => {
                    mapaPerfiles[perfil.id] = `${perfil.last_name} ${perfil.name}`;
                });

                // Eliminar fotos existentes de la misma temporada
                await trx('foto_del_anio').where('temporada', temporada).del();

                // Preparar registros para insertar
                const fotosParaInsertar = fotosExtraidas.map(foto => {
                    const imagen = mapaImagenes.get(sinExtension(foto.nombreArchivo));
                    
                    return {
                        id_foto: imagen.id,
                        puesto: foto.puesto,
                        orden: foto.orden,
                        temporada: temporada,
                        nombre_obra: imagen.title,
                        nombre_autor: mapaPerfiles[imagen.profile_id],
                        url_imagen: imagen.url
                    };
                });

                // Insertar los nuevos registros
                await trx('foto_del_anio').insert(fotosParaInsertar);

                return { temporada, cantidad: fotosParaInsertar.length };
            });

            await logAction(req, `Registro de fotos del año - Temporada ${resultado.temporada} - ${req.user.username}`, `Se registraron ${resultado.cantidad} fotos del año para la temporada ${resultado.temporada}`);

            return res.json({
                success: true,
                message: `Se registraron exitosamente ${resultado.cantidad} fotos del año para la temporada ${resultado.temporada}`
                    + (sinEleccionGeneral ? '. Falta la Fotografía del Año de jurado y público: marcala con el botón Editar en la sección de fotos del año.' : ''),
                data: {
                    temporada: resultado.temporada,
                    cantidad_fotos: resultado.cantidad
                }
            });

        } catch (error) {
            console.error('Error al registrar fotos del año:', error);
            return res.status(500).json({
                success: false,
                message: 'Error al registrar fotos del año',
                error: error.message
            });
        }
    }

    /**
     * Edita una temporada: orden de visualización, elecciones de jurado y público y video.
     */
    async editarTemporada(req, res) {
        const temporada = Number(req.params.temporada);
        const { items, url_grabacion } = req.body;
        const rechazar = (message, status = 400) => res.status(status).json({ success: false, message });

        if (!Number.isInteger(temporada) || temporada < PRIMERA_TEMPORADA_EDITABLE) {
            return rechazar(`Solo se pueden editar temporadas desde ${PRIMERA_TEMPORADA_EDITABLE}`);
        }
        const url = typeof url_grabacion === 'string' ? url_grabacion.trim() : '';
        if (url && !/^https?:\/\/\S+$/i.test(url)) {
            return rechazar('La URL del video no es válida');
        }

        try {
            const actuales = await global.knex('foto_del_anio').where('temporada', temporada).select('*');
            if (!actuales.length) {
                return rechazar('No hay fotografías cargadas para esa temporada', 404);
            }

            const porId = new Map(actuales.map(f => [f.id, f]));
            const completos = Array.isArray(items)
                && items.length === actuales.length
                && new Set(items.map(i => i?.id)).size === items.length
                && items.every(i => porId.has(i?.id)
                    && typeof i.eleccion_jurado === 'boolean'
                    && typeof i.eleccion_publico === 'boolean');
            if (!completos) {
                return rechazar('La lista de fotografías no coincide con la cargada. Recargá la página y volvé a intentarlo.');
            }

            await global.knex.transaction(async (trx) => {
                for (const [indice, item] of items.entries()) {
                    await trx('foto_del_anio').where({ id: item.id }).update({
                        orden: indice + 1,
                        puesto: armarPuesto(porId.get(item.id).puesto, item.eleccion_jurado, item.eleccion_publico)
                    });
                }

                // url_grabacion ausente: el video no se toca; vacía o null: se quita
                if (url_grabacion !== undefined) {
                    const filtro = { type: 'FOTO_DEL_ANIO', temporada };
                    const anterior = await trx('contests_records').where(filtro).first();
                    if (!url) {
                        await trx('contests_records').where(filtro).del();
                    } else if (anterior) {
                        await trx('contests_records').where(filtro).update({ url });
                    } else {
                        // Mismo concurso de referencia que usa "Agregar Grabación"
                        await trx('contests_records').insert({ ...filtro, url, contest_id: 51, object: 'Foto del Año' });
                    }
                }
            });

            await logAction(req, `Edición de fotos del año - Temporada ${temporada} - ${req.user.username}`, JSON.stringify({ items, url_grabacion }));

            const fotos = await global.knex('foto_del_anio').where('temporada', temporada).select('*').orderBy('orden', 'asc');
            const thumbnails = await global.knex('thumbnail').whereIn('image_id', fotos.map(f => f.id_foto)).select('*');
            const grabacion = await global.knex('contests_records').where({ type: 'FOTO_DEL_ANIO', temporada }).first();

            return res.json({
                success: true,
                message: 'Cambios guardados',
                data: {
                    temporada,
                    items: fotos.map(f => ({ ...f, thumbnails: thumbnails.filter(t => t.image_id === f.id_foto) })),
                    url_grabacion: grabacion?.url || null
                }
            });
        } catch (error) {
            console.error('Error al editar fotos del año:', error);
            return rechazar('Error al guardar los cambios', 500);
        }
    }

    /**
     * Obtiene las fotos del año de una temporada específica
     */
    async obtenerFotosDelAnio(req, res) {
        try {
            const { temporada } = req.params;

            if (!temporada) {
                return res.status(400).json({
                    success: false,
                    message: 'Se requiere especificar la temporada'
                });
            }

            const fotos = await global.knex('foto_del_anio')
                .where('temporada', temporada)
                .select('*')
                .orderBy('orden', 'asc');

            // Obtener IDs de fotos únicos
            const fotoIds = [...new Set(fotos.map(f => f.id_foto))];

            // Obtener todas las miniaturas de las fotos en una sola consulta
            const thumbnails = await global.knex('thumbnail')
                .whereIn('image_id', fotoIds)
                .select('*');

            // Crear mapa de miniaturas por image_id
            const thumbnailsMap = {};
            thumbnails.forEach(thumb => {
                if (!thumbnailsMap[thumb.image_id]) {
                    thumbnailsMap[thumb.image_id] = [];
                }
                thumbnailsMap[thumb.image_id].push(thumb);
            });

            // Agregar miniaturas a cada foto
            const fotosConThumbnails = fotos.map(foto => ({
                ...foto,
                thumbnails: thumbnailsMap[foto.id_foto] || []
            }));

            // Obtener URL de grabación desde contests_records si existe
            const contestRecord = await global.knex('contests_records')
                .where('type', 'FOTO_DEL_ANIO')
                .andWhere('temporada', temporada)
                .first();

            return res.json({
                success: true,
                data: fotosConThumbnails,
                total: fotosConThumbnails.length,
                url_grabacion: contestRecord?.url || null
            });

        } catch (error) {
            console.error('Error al obtener fotos del año:', error);
            return res.status(500).json({
                success: false,
                message: 'Error interno del servidor al obtener fotos del año',
                error: error.message
            });
        }
    }

    /**
     * Obtiene todas las fotos del año agrupadas por temporada
     */
    async obtenerTodasLasFotosDelAnio(req, res) {
        try {
            const fotos = await global.knex('foto_del_anio')
                .select('*')
                .orderBy('temporada', 'desc')
                .orderBy('orden', 'asc');

            // Obtener IDs de fotos únicos
            const fotoIds = [...new Set(fotos.map(f => f.id_foto))];

            // Obtener todas las miniaturas de las fotos en una sola consulta
            const thumbnails = await global.knex('thumbnail')
                .whereIn('image_id', fotoIds)
                .select('*');

            // Crear mapa de miniaturas por image_id
            const thumbnailsMap = {};
            thumbnails.forEach(thumb => {
                if (!thumbnailsMap[thumb.image_id]) {
                    thumbnailsMap[thumb.image_id] = [];
                }
                thumbnailsMap[thumb.image_id].push(thumb);
            });

            // Agregar miniaturas a cada foto
            const fotosConThumbnails = fotos.map(foto => ({
                ...foto,
                thumbnails: thumbnailsMap[foto.id_foto] || []
            }));

            // Obtener temporadas únicas
            const temporadas = [...new Set(fotos.map(f => f.temporada))];

            // Obtener URLs de grabación desde contests_records para todas las temporadas
            const contestRecords = await global.knex('contests_records')
                .where('type', 'FOTO_DEL_ANIO')
                .whereIn('temporada', temporadas)
                .select('temporada', 'url');

            // Crear mapa de URLs por temporada
            const urlsMap = {};
            contestRecords.forEach(record => {
                urlsMap[record.temporada] = record.url;
            });

            // Agrupar por temporada incluyendo url_grabacion
            const fotosPorTemporada = fotosConThumbnails.reduce((acc, foto) => {
                if (!acc[foto.temporada]) {
                    acc[foto.temporada] = {
                        fotos: [],
                        url_grabacion: urlsMap[foto.temporada] || null
                    };
                }
                acc[foto.temporada].fotos.push(foto);
                return acc;
            }, {});

            return res.json({
                success: true,
                data: fotosPorTemporada,
                total_temporadas: Object.keys(fotosPorTemporada).length,
                total_fotos: fotosConThumbnails.length
            });

        } catch (error) {
            console.error('Error al obtener todas las fotos del año:', error);
            return res.status(500).json({
                success: false,
                message: 'Error interno del servidor al obtener fotos del año',
                error: error.message
            });
        }
    }
}

module.exports = new FotoDelAnioController();