const { createFakeKnex, loadWithGlobals } = require('./_fake-knex');

const contests = [
    { id: 1, judged: 0, is_judging: 0, deleted_at: null },
    { id: 2, judged: 0, is_judging: 1, deleted_at: null },
    { id: 3, judged: 1, is_judging: 0, deleted_at: null },
    { id: 4, judged: 0, is_judging: 0, deleted_at: '2024-01-01' }
];
const judges = [{ contest_id: 1, user_id: 50 }, { contest_id: 2, user_id: 50 }, { contest_id: 3, user_id: 50 }];
const knex = createFakeKnex({ contest: contests, contest_judge: judges });
const { authorizeResultWrite } = loadWithGlobals('../../routes/contestresult.js', knex);

function mockRes() {
    const res = {
        statusCode: null, body: null,
        status(c) { res.statusCode = c; return res; },
        json(b) { res.body = b; return res; }
    };
    return res;
}
async function run(user, contestId, opts) {
    const res = mockRes();
    const out = await authorizeResultWrite({ user }, res, contestId, opts);
    return { out, res };
}

describe('V-47 authorizeResultWrite', () => {
    before(() => { global.knex = knex; });
    after(() => { delete global.knex; });

    const admin = { id: 1, role_id: 1 };
    const juez = { id: 50, role_id: 3 };
    const otro = { id: 99, role_id: 3 };

    it('404 si el concurso no existe', async () => {
        const { out, res } = await run(admin, 999, { blockWhileJudging: false });
        expect(out).toBe(null);
        expect(res.statusCode).toBe(404);
    });
    it('404 si el concurso está borrado (deleted_at)', async () => {
        const { out, res } = await run(admin, 4, { blockWhileJudging: false });
        expect(out).toBe(null);
        expect(res.statusCode).toBe(404);
    });
    it('admin puede escribir en concurso abierto y recibe el concurso', async () => {
        const { out, res } = await run(admin, '1', { blockWhileJudging: true });
        expect(out.id).toBe(1);
        expect(res.statusCode).toBe(null);
    });
    it('juez del concurso puede escribir', async () => {
        const { out } = await run(juez, 1, { blockWhileJudging: false });
        expect(out.id).toBe(1);
    });
    it('usuario no admin ni juez recibe 403', async () => {
        const { out, res } = await run(otro, 1, { blockWhileJudging: false });
        expect(out).toBe(null);
        expect(res.statusCode).toBe(403);
    });
    it('delegado (rol 2) que no es juez recibe 403', async () => {
        const { res } = await run({ id: 98, role_id: 2 }, 1, { blockWhileJudging: false });
        expect(res.statusCode).toBe(403);
    });
    it('juez de un concurso no puede escribir en otro (403)', async () => {
        // user 50 es juez del 1, 2 y 3 pero no del 4 (borrado -> 404); usamos user 51 sin asignaciones
        const { res } = await run({ id: 51, role_id: 3 }, 1, { blockWhileJudging: false });
        expect(res.statusCode).toBe(403);
    });
    it('409 si el concurso ya fue juzgado, incluso para admin', async () => {
        const { out, res } = await run(admin, 3, { blockWhileJudging: false });
        expect(out).toBe(null);
        expect(res.statusCode).toBe(409);
    });
    it('409 en juzgamiento si blockWhileJudging=true (admin y juez)', async () => {
        const a = await run(admin, 2, { blockWhileJudging: true });
        expect(a.out).toBe(null);
        expect(a.res.statusCode).toBe(409);
        const j = await run(juez, 2, { blockWhileJudging: true });
        expect(j.res.statusCode).toBe(409);
    });
    it('en juzgamiento con blockWhileJudging=false se permite (PUT)', async () => {
        const { out, res } = await run(juez, 2, { blockWhileJudging: false });
        expect(out.id).toBe(2);
        expect(res.statusCode).toBe(null);
    });
    it('el 403 tiene prioridad sobre el 409 para usuarios no autorizados', async () => {
        const { res } = await run(otro, 3, { blockWhileJudging: true });
        expect(res.statusCode).toBe(403);
    });
});
