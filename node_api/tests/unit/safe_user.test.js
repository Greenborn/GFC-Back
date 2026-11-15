const { SAFE_USER_COLUMNS, MINIMAL_USER_COLUMNS, getSafeUserColumns, isAdminOrDelegate } = require('../../utils/safe-user');

const FORBIDDEN = ['password_hash', 'password_reset_token', 'access_token', 'auth_key', 'sign_up_verif_code', 'sign_up_verif_date'];

describe('V-41/V-49 safe-user: constantes', () => {
    it('SAFE_USER_COLUMNS es la lista blanca esperada', () => {
        expect(SAFE_USER_COLUMNS).toEqual(['id', 'username', 'role_id', 'status', 'profile_id']);
    });
    it('MINIMAL_USER_COLUMNS es el mínimo para profile-contest', () => {
        expect(MINIMAL_USER_COLUMNS).toEqual(['id', 'username', 'profile_id']);
    });
    it('ninguna lista incluye hashes, tokens ni sign_up_verif_*', () => {
        for (const col of SAFE_USER_COLUMNS.concat(MINIMAL_USER_COLUMNS)) {
            expect(FORBIDDEN.includes(col)).toBe(false);
            expect(/^sign_up_verif/.test(col)).toBe(false);
            expect(/token|password/.test(col)).toBe(false);
        }
    });
    it('las columnas mínimas son subconjunto de las seguras', () => {
        for (const col of MINIMAL_USER_COLUMNS) expect(SAFE_USER_COLUMNS.includes(col)).toBe(true);
    });
    it('no incluye email por defecto', () => {
        expect(SAFE_USER_COLUMNS.includes('email')).toBe(false);
    });
});

describe('V-41/V-49 safe-user: isAdminOrDelegate', () => {
    it('true para rol 1 y 2 (número o string)', () => {
        expect(isAdminOrDelegate({ role_id: 1 })).toBe(true);
        expect(isAdminOrDelegate({ role_id: 2 })).toBe(true);
        expect(isAdminOrDelegate({ role_id: '1' })).toBe(true);
        expect(isAdminOrDelegate({ role_id: '2' })).toBe(true);
    });
    it('false para concursante (3) y otros roles', () => {
        expect(isAdminOrDelegate({ role_id: 3 })).toBe(false);
        expect(isAdminOrDelegate({ role_id: '3' })).toBe(false);
        expect(isAdminOrDelegate({ role_id: 4 })).toBe(false);
        expect(isAdminOrDelegate({ role_id: 0 })).toBe(false);
    });
    it('false para requester ausente o sin role_id', () => {
        expect(isAdminOrDelegate(null)).toBe(false);
        expect(isAdminOrDelegate(undefined)).toBe(false);
        expect(isAdminOrDelegate({})).toBe(false);
        expect(isAdminOrDelegate({ role_id: null })).toBe(false);
    });
});

describe('V-41/V-49 safe-user: getSafeUserColumns', () => {
    it('admin recibe email', () => {
        expect(getSafeUserColumns({ role_id: 1 })).toEqual(SAFE_USER_COLUMNS.concat('email'));
    });
    it('delegado recibe email', () => {
        expect(getSafeUserColumns({ role_id: '2' }).includes('email')).toBe(true);
    });
    it('concursante no recibe email', () => {
        expect(getSafeUserColumns({ role_id: 3 }).includes('email')).toBe(false);
    });
    it('sin requester no recibe email', () => {
        expect(getSafeUserColumns(null).includes('email')).toBe(false);
        expect(getSafeUserColumns(undefined)).toEqual(SAFE_USER_COLUMNS);
    });
    it('respeta baseColumns (mínimas) y agrega email solo a admin/delegado', () => {
        expect(getSafeUserColumns({ role_id: 3 }, MINIMAL_USER_COLUMNS)).toEqual(MINIMAL_USER_COLUMNS);
        expect(getSafeUserColumns({ role_id: 1 }, MINIMAL_USER_COLUMNS)).toEqual(MINIMAL_USER_COLUMNS.concat('email'));
    });
    it('no muta las constantes exportadas', () => {
        const a = getSafeUserColumns({ role_id: 1 });
        a.push('x');
        const b = getSafeUserColumns({ role_id: 3 });
        b.push('y');
        expect(SAFE_USER_COLUMNS.length).toBe(5);
        expect(MINIMAL_USER_COLUMNS.length).toBe(3);
    });
    it('el resultado nunca contiene columnas prohibidas', () => {
        for (const role of [1, 2, 3, null]) {
            for (const col of getSafeUserColumns(role ? { role_id: role } : null)) {
                expect(FORBIDDEN.includes(col)).toBe(false);
            }
        }
    });
});
