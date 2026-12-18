const express = require('express');
const router = express.Router();
const authMiddleware = require('../middleware/authMiddleware');
const { actualizarRanking } = require('../controllers/ranking');
const { invalidateContestResultCache } = require('./contestresult');
const { invalidateJudgedZip } = require('../utils/contest-zip');
const { actualizarIndiceImagenes } = require('../utils/busqueda-imagenes.js');

// Función asíncrona para complementar la información de cada resultado con datos de la imagen, el profile, el contest_result, la metric y la metric_abm.
// En modo 'ORDEN_MERITO' el nombre de carpeta ("premio") es en realidad el número de posición
// (1ro, 2do, ...) y no se busca en el catálogo metric_abm.
async function complementaInfoImagen(resultado, knex, scoringMode) {
  const imagen = await knex('image').where({ code: resultado.code }).first();
  let profile = null;
  let contestResult = null;
  let metric = null;
  let metricAbm = null;
  if (imagen) {
    if (imagen.profile_id) {
      profile = await knex('profile').where({ id: imagen.profile_id }).first();
    }
    contestResult = await knex('contest_result').where({ image_id: imagen.id }).first();
    if (contestResult && contestResult.metric_id) {
      metric = await knex('metric').where({ id: contestResult.metric_id }).first();
    }
  }

  if (scoringMode === 'ORDEN_MERITO') {
    if (!/^\d+$/.test(String(resultado.premio).trim())) {
      throw new Error(`La carpeta '${resultado.premio}' no es una posición numérica válida para un concurso de orden de mérito (code: ${resultado.code})`);
    }
  } else {
    // Buscar metric_abm por prize = resultado.premio
    metricAbm = await knex('metric_abm').where({ prize: resultado.premio }).first();
    if (!metricAbm) {
      throw new Error(`No se encontró metric_abm para el premio '${resultado.premio}' (code: ${resultado.code})`);
    }
  }

  return {
    ...resultado,
    imagen: imagen || null,
    profile: profile || null,
    contest_result: contestResult || null,
    metric: metric || null,
    metric_abm: metricAbm
  };
}

// Función asíncrona para actualizar el prize y el score en la tabla metric
async function updatePrizeInMetric(obj, trx) {
  if (!obj.metric || !obj.metric.id) {
    throw new Error(`No se puede actualizar metric: objeto sin metric o sin id (code: ${obj.code})`);
  }
  const scoreInt = Math.round(Number(obj.metric_abm.score));
  await trx('metric').where({ id: obj.metric.id }).update({ prize: obj.premio, score: scoreInt });
  return { code: obj.code, metric_id: obj.metric.id, nuevo_prize: obj.premio, nuevo_score: scoreInt };
}

// Función asíncrona para actualizar la posición (orden de mérito) en contest_result
async function updatePositionInContestResult(obj, trx) {
  if (!obj.contest_result || !obj.contest_result.id) {
    throw new Error(`No se puede actualizar contest_result: objeto sin contest_result o sin id (code: ${obj.code})`);
  }
  const positionInt = Number(obj.premio);
  await trx('contest_result').where({ id: obj.contest_result.id }).update({ position: positionInt });
  return { code: obj.code, contest_result_id: obj.contest_result.id, nueva_posicion: positionInt };
}

// Endpoint: POST /results/judging
router.post('/judging', authMiddleware, async (req, res) => {
  if (!req.user || req.user.role_id != '1') {
    console.log(req.user)
    return res.status(403).json({ success: false, message: 'Acceso denegado: solo administradores' });
  }

  try {
    // Logging detallado para debug
    console.log('═══════════════════════════════════════════════════════');
    console.log('POST /results/judging - Inicio del procesamiento');
    console.log('Body recibido - Keys:', Object.keys(req.body));
    console.log('Body recibido - Tipo:', typeof req.body);
    
    const estructura = req.body.estructura;
    console.log('Estructura - Tipo:', typeof estructura);
    console.log('Estructura - Es null:', estructura === null);
    console.log('Estructura - Es undefined:', estructura === undefined);
    
    // Validación mejorada
    if (!estructura) {
      console.error('ERROR: Estructura no definida');
      return res.status(400).json({ 
        success: false, 
        message: 'Estructura inválida o faltante',
        detalle: 'El campo "estructura" no está presente en el body'
      });
    }
    
    if (typeof estructura !== 'object' || Array.isArray(estructura)) {
      console.error('ERROR: Estructura no es un objeto válido');
      return res.status(400).json({ 
        success: false, 
        message: 'Estructura inválida o faltante',
        detalle: 'El campo "estructura" debe ser un objeto, no un array o valor primitivo'
      });
    }
    
    const concursosKeys = Object.keys(estructura);
    if (concursosKeys.length === 0) {
      console.error('ERROR: Estructura vacía');
      return res.status(400).json({ 
        success: false, 
        message: 'Estructura inválida o faltante',
        detalle: 'La estructura no contiene ningún concurso'
      });
    }
    
    console.log('Concursos encontrados:', concursosKeys);
    console.log('INICIO procesamiento de estructura');
    console.log('═══════════════════════════════════════════════════════');
    
    const informe = {
      no_encontradas: {
        metric: [],
        image: [],
      },
      procesadas: []
    };

    // Recorrido y extracción de información de la estructura
    const resultados = [];
  
  // Iterar sobre los concursos (primer nivel de la estructura)
  for (let nombreConcurso in estructura) {
    const concursoData = estructura[nombreConcurso];
    
    // Iterar sobre las categorías (segundo nivel: "Primera", "Estímulo", etc.)
    for (const categoria in concursoData) {
      let categoriaNormalizada = categoria === 'Estmulo' ? 'Estimulo' : categoria;
      const categoriaData = concursoData[categoria];
      
      // Iterar sobre las secciones (tercer nivel: "Sub Sección", "Monocromo", "Color")
      for (const seccion in categoriaData) {
        const seccionData = categoriaData[seccion];
        
        // Iterar sobre los premios (cuarto nivel: "1er PREMIO", "ACEPTADA", etc.)
        for (const premio in seccionData) {
          const premioData = seccionData[premio];
          
          // Verificar que exista __files
          if (!premioData.__files || !Array.isArray(premioData.__files)) {
            continue;
          }
          
          const archivos = premioData.__files;
          for (const archivo of archivos) {
            // Extracción de datos del nombre de archivo
            let nombreSinExtension = archivo.replace('.jpg', '').replace('Copia de ', '');
            let partes = nombreSinExtension.split('_');
            let id_usuario = partes[0];
            let anio = partes[1];
            let id_concurso = partes[2];
            // La sección puede tener guiones bajos si tiene espacios
            let id_imagen = partes[partes.length - 1];
            let seccionArchivo = partes.slice(3, partes.length - 1).join('_');
            let code = nombreSinExtension;
            resultados.push({
              nombreConcurso,
              categoria: categoriaNormalizada,
              seccion,
              premio,
              archivo,
              id_usuario,
              anio,
              id_concurso,
              seccionArchivo,
              id_imagen,
              code
            });
          }
        }
      }
    }
  }
  // Resolver el concurso real y su modalidad de calificación (TRADICIONAL | ORDEN_MERITO)
  // a partir del id_concurso embebido en el nombre de archivo, antes de validar/actualizar.
  const idConcursoDetectado = resultados.length > 0 ? Number(resultados[0].id_concurso) : null;
  let scoringMode = 'TRADICIONAL';
  if (idConcursoDetectado) {
    const contestDetectado = await global.knex('contest').where({ id: idConcursoDetectado }).first();
    scoringMode = (contestDetectado && contestDetectado.scoring_mode) || 'TRADICIONAL';
  }

  // Complementar la información de cada resultado con datos de la imagen y demás tablas
  const resultadosCompletos = await Promise.all(resultados.map(r => complementaInfoImagen(r, global.knex, scoringMode)));

  // Iniciar transacción y actualizar metric.prize/metric.score (modo TRADICIONAL) o contest_result.position (modo ORDEN_MERITO)
  let updates = [];
  let contestIds = [];
  await global.knex.transaction(async trx => {
    updates = await Promise.all(resultadosCompletos.map(obj =>
      scoringMode === 'ORDEN_MERITO' ? updatePositionInContestResult(obj, trx) : updatePrizeInMetric(obj, trx)
    ));
    // Obtener los contest_id únicos de los resultados
    contestIds = [...new Set(resultadosCompletos.map(obj => obj.contest_result && obj.contest_result.contest_id).filter(Boolean))];
    if (contestIds.length !== 1) {
      throw new Error(`Solo se permite cargar resultados de un concurso por vez. Se detectaron los siguientes contest_id: ${contestIds.join(', ')}`);
    }
    // Actualizar judged=true en el único concurso involucrado
    await trx('contest').where({ id: contestIds[0] }).update({ judged: true });
  });

  invalidateContestResultCache();
  actualizarIndiceImagenes({ contest_id: Number(contestIds[0]) });
  invalidateJudgedZip(contestIds[0]);

  // Actualizar image_metadata con los resultados del jurado
  const contestName = await global.knex('contest').where({ id: contestIds[0] }).select('name').first();
  const judgedAt = new Date().toISOString();
  for (const obj of resultadosCompletos) {
    if (!obj.imagen || !obj.imagen.id) continue;
    const metadata = scoringMode === 'ORDEN_MERITO'
      ? {
        contest_id: Number(contestIds[0]),
        contest_name: contestName?.name || obj.nombreConcurso,
        section_name: obj.seccion,
        category: obj.categoria,
        position: Number(obj.premio),
        judged_at: judgedAt
      }
      : {
        contest_id: Number(contestIds[0]),
        contest_name: contestName?.name || obj.nombreConcurso,
        section_name: obj.seccion,
        category: obj.categoria,
        prize: obj.premio,
        score: obj.metric_abm ? Math.round(Number(obj.metric_abm.score)) : null,
        judged_at: judgedAt
      };
    const existingMetadata = obj.imagen.image_metadata || {};
    const merged = { ...existingMetadata, ...metadata };
    await global.knex('image').where({ id: obj.imagen.id }).update({ image_metadata: merged });
  }

  console.log('═══════════════════════════════════════════════════════');
  console.log('POST /results/judging - Procesamiento exitoso');
  console.log('Total de actualizaciones:', updates.length);
  console.log('═══════════════════════════════════════════════════════');

  res.json({ success: true, actualizaciones: updates });
  
  } catch (error) {
    console.error('═══════════════════════════════════════════════════════');
    console.error('ERROR en POST /results/judging:', error.message);
    console.error('Stack:', error.stack);
    console.error('═══════════════════════════════════════════════════════');
    
    return res.status(500).json({ 
      success: false, 
      message: 'Error al procesar los resultados',
      error: error.message,
      detalle: process.env.NODE_ENV === 'development' ? error.stack : undefined
    });
  }
});

// Endpoint: POST /results/recalcular-ranking
router.post('/recalcular-ranking', authMiddleware, async (req, res) => {
  if (!req.user || req.user.role_id != '1') {
    console.log(req.user)
    return res.status(403).json({ success: false, message: 'Acceso denegado: solo administradores' });
  }

  try {
    console.log('Iniciando recálculo de ranking con lógica Node...');
    const resultado = await actualizarRanking();
    res.json({ 
      success: true, 
      message: resultado?.message || 'Ranking recalculado exitosamente',
      output: resultado 
    });
    
  } catch (error) {
    console.error('Error al recalcular ranking:', error);
    return res.status(500).json({ 
      success: false, 
      message: 'Error interno al recalcular ranking',
      error: error.message 
    });
  }
});

module.exports = router;