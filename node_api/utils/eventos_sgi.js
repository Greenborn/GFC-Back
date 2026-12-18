// Puente hacia el paquete @greenborn/express-greenborn-sgi-eventos (avisos al panel de eventos del SGI).
// Sin SGI_EVENTOS_URL y SGI_EVENTOS_API_KEY queda inactivo. Es secundario: nunca debe hacer fallar la operación.
// No incluir datos personales (email, usuario, IP).
const sgi = require('@greenborn/express-greenborn-sgi-eventos').crear({ app: 'gfc-node-api' });

function avisar(tipo, mensaje, datos) {
  try {
    return Promise.resolve(sgi.evento(tipo, mensaje, datos)).catch((error) => {
      console.log(`[eventos-sgi] No se pudo enviar el evento ${tipo}: ${error.message}`);
      return false;
    });
  } catch (error) {
    console.log(`[eventos-sgi] Error al preparar el evento ${tipo}: ${error.message}`);
    return Promise.resolve(false);
  }
}

module.exports = {
  middlewareErrores: () => sgi.middlewareErrores(),
  capturarErroresGlobales: (opciones) => sgi.capturarErroresGlobales(opciones),
  capturarConsoleError: () => sgi.capturarConsoleError(),
  reportarError: (error, contexto) => sgi.reportarError(error, contexto),
  servicioIniciado: (puerto) => avisar('inicio_servicio', 'Servidor iniciado', { puerto: Number(puerto) }),
  concursoCreado: (id, nombre) => avisar('concurso_creado', `Nuevo concurso #${id}: ${nombre}`.slice(0, 1000), { id_concurso: Number(id), nombre }),
  usuarioRegistrado: (metodo) => avisar('usuario_registrado', 'Nuevo usuario registrado', { metodo }),
  fotoPublicada: (id) => avisar('foto_publicada', `Nueva foto publicada #${id}`, { id_imagen: Number(id) })
};
