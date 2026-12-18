const config = require('dotenv').config()
global.config = config.parsed

const express = require("express")
const app_admin = require('express')();
const server_admin = require('http').Server(app_admin);
const cors = require('cors')
const Session = require('express-session')
const SessionFileStore = require('session-file-store')(Session)
const bodyParser = require("body-parser")
require('./knexfile.js'); // Esto inicializa global.knex
const LogOperacion = require('./controllers/log_operaciones.js');
const sso = require('./sso.js');
const eventosSgi = require('./utils/eventos_sgi.js');

// Errores no controlados y console.error(Error) se reportan al SGI
eventosSgi.capturarErroresGlobales();
eventosSgi.capturarConsoleError();

// Configuración de CORS
const cors_origin = (process.env.CORS_ORIGIN || 'http://localhost:3000').split(' ')
var corsOptions = {
    credentials: true,
    origin: cors_origin
}
app_admin.use(cors(corsOptions))

// Configuración de body parser
app_admin.use(bodyParser.json({ limit: '100mb', extended: true }))

// Si el front envía unique_id repetido (ej. el interceptor del SSO y un append manual),
// Express lo parsea como array y el middleware SSO responde 400 "unique_id requerido".
// Nos quedamos con el primer valor para que la validación no falle.
app_admin.use((req, res, next) => {
  if (Array.isArray(req.query?.unique_id)) {
    req.query.unique_id = req.query.unique_id[0];
  }
  next();
})

// Configuración de sesiones
app_admin.use(Session({
    store: new SessionFileStore({
        path: './sessions' 
    }),
    secret: 'admin_session_secret',
    saveUninitialized: false,
    resave: true,
    cookie: {
        maxAge: 60 * 60 * 1000 * 24, // 1 día
        rolling: true
    }
}))

// Health check endpoint
app_admin.get('/health', async (req, res) => {
    try {
        // Verificar conexión a base de datos
        await global.knex.raw('SELECT 1');
        
        res.json({
            status: 'healthy',
            database: {
                client: process.env.DB_CLIENT || 'postgresql',
                host: process.env.DB_HOST,
                port: process.env.DB_PORT || (process.env.DB_CLIENT === 'mysql' ? 3306 : 5432),
                database: process.env.DB_NAME,
                status: 'connected'
            },
            system: {
                writeMode: process.env.MODO_ESCRITURA || 'READ_WRITE',
                readOnly: (process.env.MODO_ESCRITURA || 'READ_WRITE') === 'READ_ONLY'
            },
            timestamp: new Date().toISOString()
        });
    } catch (error) {
        console.error('Health check failed:', error);
        res.status(503).json({
            status: 'unhealthy',
            database: {
                client: process.env.DB_CLIENT || 'postgresql',
                host: process.env.DB_HOST,
                port: process.env.DB_PORT || (process.env.DB_CLIENT === 'mysql' ? 3306 : 5432),
                database: process.env.DB_NAME,
                status: 'disconnected',
                error: error.message
            },
            system: {
                writeMode: process.env.MODO_ESCRITURA || 'READ_WRITE',
                readOnly: (process.env.MODO_ESCRITURA || 'READ_WRITE') === 'READ_ONLY'
            },
            timestamp: new Date().toISOString()
        });
    }
});

// Rutas de la API
app_admin.use('/api/auth', require('./routes/auth.js'));
app_admin.use('/api/user', sso.router);
app_admin.use('/api/category', require('./routes/category.js'));
app_admin.use('/api/fotoclub', require('./routes/fotoclub.js'));
app_admin.use('/api/role', require('./routes/role.js'));
app_admin.use('/api', require('./routes/contestresult.js'));
app_admin.use('/api/section', require('./routes/section.js'));
app_admin.use('/api/metric', require('./routes/metrics.js'));
app_admin.use('/api/metric-abm', require('./routes/metric-abm.js'));
app_admin.use('/api/user', require('./routes/user.js'));
app_admin.use('/api/user', require('./routes/user_preferences.js'));
app_admin.use('/api/profile', require('./routes/profile.js'));
app_admin.use('/api/profile-registrable', require('./routes/profile-registrable.js'));
app_admin.use('/api/profile-contest', require('./routes/profile-contest.js'));
app_admin.use('/api/contests', require('./routes/contest.js'));
app_admin.use('/api/contest', require('./routes/contest.js')); // Ruta compatible con API PHP
app_admin.use('/api/contest-category', require('./routes/contest-category.js'));
app_admin.use('/api/contest-section', require('./routes/contest-section.js'));
app_admin.use('/api/contest-record', require('./routes/contestrecord.js')); // CRUD de contests_records
app_admin.use('/api/contest-judge', require('./routes/contest-judge.js')); // CRUD de jueces de concurso
app_admin.use('/api/contest-authorized-participants', require('./routes/contest-authorized-participant.js')); // Listado de participantes autorizados por concurso
app_admin.use('/api/contest-preselected-photo', require('./routes/contest-preselected-photo.js')); // Preselección de fotos por jurado
app_admin.use('/api/contest-approve', require('./routes/contest-approve.js')); // Visto bueno de preselección para avanzar de fase
app_admin.use('/api/contest-puntuacion', require('./routes/contest-puntuacion.js')); // Votos de métricas tentativas en puntuación
app_admin.use('/api/images', require('./routes/images.js'));
app_admin.use('/api/log', require('./routes/log.js'));
app_admin.use('/api/operation-log', require('./routes/operation-log.js'));
app_admin.use('/api/results', require('./routes/results.js'));
app_admin.use('/api/ranking', require('./routes/ranking.js'));
app_admin.use('/api/foto-del-anio', require('./routes/foto_del_anio.js'));
app_admin.use('/api/footer', require('./routes/footer.js'));

// WebSocket complementario (socket.io) autenticado vía SSO
const cors_origins = cors_origin;
const socket = sso.attachSocket(server_admin, {
    path: process.env.SOCKET_PATH || '/socket.io',
    corsOrigin: cors_origins
});

// Handler por función: el cliente invoca emit('echo', payload, ack)
socket.onFunction('echo', ({ payload, ack, user }) => {
    ack({ success: true, echo: payload, user: user?.id });
});

// Ejemplo: broadcast periódico de ping (comentado)
// setInterval(() => socket.broadcast('ping', { ts: Date.now() }), 30000);

global.socket = socket;

// Presencia de jueces en tiempo real vía WebSockets (contest:join/heartbeat/leave)
require('./utils/judge-socket').init(socket);

// Manejo de errores global
app_admin.use(eventosSgi.middlewareErrores());
app_admin.use((err, req, res, next) => {
    console.error('Error no manejado:', err);
    res.status(500).json({
        error: 'Error interno del servidor',
        message: process.env.NODE_ENV === 'development' ? err.message : 'Algo salió mal'
    });
});

// Puerto del servidor
const port = process.env.SERVICE_PORT_ADMIN || 3000;

// Ejecutar migraciones automáticas antes de iniciar el servidor
global.knex.migrate.latest()
  .then(() => console.log('Migraciones ejecutadas correctamente'))
  .catch(err => console.error('Error al ejecutar migraciones:', err.message))
  .finally(() => {
    server_admin.listen(port, () => {
        console.log(`Servidor API Admin escuchando en puerto ${port}`);
        eventosSgi.servicioIniciado(port);
        console.log(`Base de datos configurada: ${process.env.DB_CLIENT || 'postgresql'}`);
        console.log(`Health check disponible en: http://localhost:${port}/health`);
    });

    // Log de inicio del servidor
    setTimeout(async () => {
        try {
            await LogOperacion(0, 'Se inicia el servidor', null, new Date());
            console.log('Log de inicio del servidor registrado exitosamente');
        } catch (error) {
            console.error('Error al registrar log de inicio:', error);
        }
    }, 1000);
  });

// Manejo de señales de terminación
process.on('SIGTERM', () => {
    console.log('SIGTERM recibido, cerrando servidor...');
    server_admin.close(() => {
        console.log('Servidor cerrado');
        process.exit(0);
    });
});

process.on('SIGINT', () => {
    console.log('SIGINT recibido, cerrando servidor...');
    server_admin.close(() => {
        console.log('Servidor cerrado');
        process.exit(0);
    });
});