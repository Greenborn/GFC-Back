const { createFakeKnex, loadWithGlobals } = require('./_fake-knex');

const profiles = [
    { id: 10, fotoclub_id: 5 },   // delegado
    { id: 11, fotoclub_id: 5 },   // concursante mismo club
    { id: 12, fotoclub_id: 6 },   // concursante otro club
    { id: 13, fotoclub_id: null }, // sin club
    { id: 14, fotoclub_id: null }  // sin club (delegado sin club)
];
const knex = createFakeKnex({ profile: profiles });
const { canManageUser } = loadWithGlobals('../../routes/user.js', knex);

describe('V-18 canManageUser', () => {
    before(() => { global.knex = knex; });
    after(() => { delete global.knex; });

    it('admin (1) gestiona a cualquiera, incluso otro admin', async () => {
        expect(await canManageUser({ role_id: 1 }, { role_id: 1, profile_id: 12 })).toBe(true);
        expect(await canManageUser({ role_id: '1' }, { role_id: 2, profile_id: 12 })).toBe(true);
    });
    it('delegado gestiona concursante de su mismo fotoclub', async () => {
        expect(await canManageUser({ role_id: 2, profile_id: 10 }, { role_id: 3, profile_id: 11 })).toBe(true);
        expect(await canManageUser({ role_id: '2', profile_id: 10 }, { role_id: '3', profile_id: 11 })).toBe(true);
    });
    it('delegado NO gestiona concursante de otro fotoclub', async () => {
        expect(await canManageUser({ role_id: 2, profile_id: 10 }, { role_id: 3, profile_id: 12 })).toBe(false);
    });
    it('delegado NO gestiona admin ni otro delegado (escalada)', async () => {
        expect(await canManageUser({ role_id: 2, profile_id: 10 }, { role_id: 1, profile_id: 11 })).toBe(false);
        expect(await canManageUser({ role_id: 2, profile_id: 10 }, { role_id: 2, profile_id: 11 })).toBe(false);
    });
    it('delegado sin fotoclub no gestiona a nadie (ni a usuarios sin fotoclub)', async () => {
        expect(await canManageUser({ role_id: 2, profile_id: 14 }, { role_id: 3, profile_id: 13 })).toBe(false);
        expect(await canManageUser({ role_id: 2, profile_id: 14 }, { role_id: 3, profile_id: 11 })).toBe(false);
    });
    it('delegado con perfil inexistente no gestiona', async () => {
        expect(await canManageUser({ role_id: 2, profile_id: 999 }, { role_id: 3, profile_id: 11 })).toBe(false);
    });
    it('target con perfil inexistente no es gestionable', async () => {
        expect(await canManageUser({ role_id: 2, profile_id: 10 }, { role_id: 3, profile_id: 999 })).toBe(false);
    });
    it('target nulo o undefined no es gestionable por delegado', async () => {
        expect(await canManageUser({ role_id: 2, profile_id: 10 }, null)).toBe(false);
        expect(await canManageUser({ role_id: 2, profile_id: 10 }, undefined)).toBe(false);
    });
    it('concursante (3) y otros roles no gestionan a nadie', async () => {
        expect(await canManageUser({ role_id: 3, profile_id: 10 }, { role_id: 3, profile_id: 11 })).toBe(false);
        expect(await canManageUser({ role_id: 4, profile_id: 10 }, { role_id: 3, profile_id: 11 })).toBe(false);
        expect(await canManageUser({ role_id: undefined }, { role_id: 3, profile_id: 11 })).toBe(false);
    });
});
