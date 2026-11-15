const { createFakeKnex } = require('./_fake-knex');
const { canJudge, canViewJudging } = require('../../utils/judging-access');

const knex = createFakeKnex({
    contest: [
        { id: 1, is_test: 0, deleted_at: null },
        { id: 2, is_test: 1, deleted_at: null },
        { id: 3, is_test: '1', deleted_at: null },
        { id: 4, is_test: 0, deleted_at: '2024-01-01' }
    ],
    contest_judge: [{ contest_id: 1, user_id: 50 }]
});

describe('judging-access (helpers de V-47)', () => {
    before(() => { global.knex = knex; });
    after(() => { delete global.knex; });

    it('canJudge: true solo para el juez asignado', async () => {
        expect(await canJudge({ user: { id: 50 } }, 1)).toBe(true);
        expect(await canJudge({ user: { id: 51 } }, 1)).toBe(false);
        expect(await canJudge({ user: { id: 50 } }, 2)).toBe(false);
    });
    it('canViewJudging: concurso inexistente o borrado es false', async () => {
        expect(await canViewJudging({ user: {} }, 999)).toBe(false);
        expect(await canViewJudging({ user: {} }, 4)).toBe(false);
    });
    it('canViewJudging: concurso normal es visible para cualquiera', async () => {
        expect(await canViewJudging({ user: { id: 1 } }, 1)).toBe(true);
    });
    it('canViewJudging: concurso de prueba solo con is_test_enabled (1, true o "1")', async () => {
        expect(await canViewJudging({ user: { is_test_enabled: 0 } }, 2)).toBe(false);
        expect(await canViewJudging({ user: {} }, 2)).toBe(false);
        expect(await canViewJudging({}, 2)).toBe(false);
        expect(await canViewJudging({ user: { is_test_enabled: 1 } }, 2)).toBe(true);
        expect(await canViewJudging({ user: { is_test_enabled: true } }, 2)).toBe(true);
        expect(await canViewJudging({ user: { is_test_enabled: '1' } }, 3)).toBe(true);
    });
});
