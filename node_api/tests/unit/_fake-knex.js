// Knex falso mínimo para tests unitarios (sin DB). Soporta where(obj), whereNull, first, update.
// Los archivos que no terminan en .test.js no son ejecutados por el runner.
function createFakeKnex(tables) {
    const updates = [];
    const knex = (table) => {
        let conds = {};
        let nullCols = [];
        const rows = () => (tables[table] || []).filter(r =>
            Object.keys(conds).every(k => String(r[k]) === String(conds[k])) &&
            nullCols.every(c => r[c] === null || r[c] === undefined));
        const chain = {
            where(c) { conds = Object.assign({}, conds, c); return chain; },
            whereNull(c) { nullCols.push(c); return chain; },
            first() { return Promise.resolve(rows()[0]); },
            update(data) { updates.push({ table, where: Object.assign({}, conds), data }); return Promise.resolve(rows().length); }
        };
        return chain;
    };
    knex.updates = updates;
    return knex;
}

// Carga un router con global.knex/config temporales (los routers requieren global.knex al cargar).
function loadWithGlobals(modulePath, knex, config) {
    const prevK = global.knex, prevC = global.config;
    global.knex = knex; global.config = config || {};
    try { return require(modulePath); } finally { global.knex = prevK; global.config = prevC; }
}

module.exports = { createFakeKnex, loadWithGlobals };
