const crypto = require('crypto');
const { createFakeKnex, loadWithGlobals } = require('./_fake-knex');

const knex = createFakeKnex({});
const auth = loadWithGlobals('../../routes/auth.js', knex);
const { validarCodigoRecuperacion, hashRecoveryToken } = auth;

const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const TTL = 180000;

function userWith(code, attempts, ageMs) {
    const token = attempts === undefined ? sha(code) : `${sha(code)}:${attempts}`;
    return { id: 7, password_reset_token: token, pass_recovery_date: new Date(Date.now() - ageMs) };
}

describe('V-03 validarCodigoRecuperacion', () => {
    before(() => { global.knex = knex; global.config = { verify_code_time: TTL }; });
    after(() => { delete global.knex; delete global.config; });
    const reset = () => { knex.updates.length = 0; };

    it('hashRecoveryToken es sha256 hex', () => {
        expect(hashRecoveryToken('abc123')).toBe(sha('abc123'));
        expect(hashRecoveryToken('abc123').length).toBe(64);
    });
    it('código correcto dentro del TTL devuelve true sin escribir en DB', async () => {
        reset();
        expect(await validarCodigoRecuperacion(userWith('a1b2c3', 0, 1000), 'a1b2c3')).toBe(true);
        expect(knex.updates.length).toBe(0);
    });
    it('formato sin contador de intentos también valida', async () => {
        reset();
        expect(await validarCodigoRecuperacion(userWith('a1b2c3', undefined, 1000), 'a1b2c3')).toBe(true);
    });
    it('código incorrecto devuelve false e incrementa el contador', async () => {
        reset();
        const u = userWith('a1b2c3', 1, 1000);
        expect(await validarCodigoRecuperacion(u, 'ffffff')).toBe(false);
        expect(knex.updates.length).toBe(1);
        expect(knex.updates[0].data.password_reset_token).toBe(`${sha('a1b2c3')}:2`);
        expect(knex.updates[0].where.password_reset_token).toBe(u.password_reset_token);
    });
    it('el 5to intento fallido invalida el código (limpia token y fecha)', async () => {
        reset();
        expect(await validarCodigoRecuperacion(userWith('a1b2c3', 4, 1000), 'ffffff')).toBe(false);
        expect(knex.updates.length).toBe(1);
        expect(knex.updates[0].data).toEqual({ password_reset_token: null, pass_recovery_date: null });
    });
    it('con 5 intentos previos rechaza incluso el código correcto y limpia', async () => {
        reset();
        expect(await validarCodigoRecuperacion(userWith('a1b2c3', 5, 1000), 'a1b2c3')).toBe(false);
        expect(knex.updates[0].data).toEqual({ password_reset_token: null, pass_recovery_date: null });
    });
    it('código expirado (> TTL) rechaza el correcto y limpia', async () => {
        reset();
        expect(await validarCodigoRecuperacion(userWith('a1b2c3', 0, TTL + 5000), 'a1b2c3')).toBe(false);
        expect(knex.updates[0].data).toEqual({ password_reset_token: null, pass_recovery_date: null });
    });
    it('fecha futura (reloj raro) se rechaza', async () => {
        reset();
        expect(await validarCodigoRecuperacion(userWith('a1b2c3', 0, -60000), 'a1b2c3')).toBe(false);
    });
    it('usa 180000 ms por defecto si verify_code_time no es válido', async () => {
        reset();
        global.config = {};
        try {
            expect(await validarCodigoRecuperacion(userWith('a1b2c3', 0, 100000), 'a1b2c3')).toBe(true);
            expect(await validarCodigoRecuperacion(userWith('a1b2c3', 0, 200000), 'a1b2c3')).toBe(false);
        } finally { global.config = { verify_code_time: TTL }; }
    });
    it('sin token guardado, sin fecha o token no string devuelve false sin tocar DB', async () => {
        reset();
        expect(await validarCodigoRecuperacion({ id: 1, password_reset_token: null, pass_recovery_date: new Date() }, 'x')).toBe(false);
        expect(await validarCodigoRecuperacion({ id: 1, password_reset_token: sha('x'), pass_recovery_date: null }, 'x')).toBe(false);
        expect(await validarCodigoRecuperacion({ id: 1 }, 'x')).toBe(false);
        expect(knex.updates.length).toBe(0);
    });
    it('código vacío o undefined no valida', async () => {
        reset();
        expect(await validarCodigoRecuperacion(userWith('a1b2c3', 0, 1000), '')).toBe(false);
        expect(await validarCodigoRecuperacion(userWith('a1b2c3', 0, 1000), undefined)).toBe(false);
    });
    it('token almacenado corrupto (no hex) no valida ni lanza', async () => {
        reset();
        const u = { id: 7, password_reset_token: 'zzzz:0', pass_recovery_date: new Date() };
        expect(await validarCodigoRecuperacion(u, 'a1b2c3')).toBe(false);
    });
});
