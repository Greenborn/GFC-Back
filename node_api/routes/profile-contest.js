const express = require('express');
const router = express.Router();
const authMiddleware = require('../middleware/authMiddleware');
const writeProtection = require('../middleware/writeProtection');
const { logAction } = require('../utils/log.js');
const { normalizeFilterValue, parseFilterParams, applyFilterObject } = require('../utils/filters.js');
const { insertAndGetId, insertAndGet } = require('../utils/db.js');
const { MINIMAL_USER_COLUMNS, getSafeUserColumns } = require('../utils/safe-user.js');
const { actualizarIndiceImagenes } = require('../utils/busqueda-imagenes.js');

router.get('/', authMiddleware, async (req, res) => {
  try {
    const currentUser = req.user;
    const isAdmin = String(currentUser.role_id) === '1';
    const isDelegate = String(currentUser.role_id) === '2';

    const filterParams = parseFilterParams(req.query);

    if (filterParams.contest_id == null) {
      return res.status(400).json({ success: false, message: 'El parámetro filter[contest_id] es obligatorio' });
    }

    const roleGet = req.query.role || filterParams.role || '3';
    delete filterParams.role;

    const expand = String(req.query.expand || '')
      .split(',')
      .map(item => item.trim())
      .filter(Boolean);

    let query = global.knex('profile_contest').select('*');
    applyFilterObject(query, filterParams, { nestedKey: 'profile', skipKeys: ['role'] });

    if (!isAdmin) {
      const judgedContestIdsQuery = global.knex('contest')
        .select('id')
        .where('judged', true);

      let profileCondition;
      if (isDelegate) {
        const currentProfile = await global.knex('profile').where({ id: currentUser.profile_id }).first();
        const fotoclubId = currentProfile ? currentProfile.fotoclub_id : null;
        if (fotoclubId) {
          profileCondition = function () {
            this.whereIn('profile_id', function () {
              this.select('id').from('profile').where({ fotoclub_id: fotoclubId });
            });
          };
        } else {
          profileCondition = function () {
            this.where('profile_id', -1);
          };
        }
      } else {
        profileCondition = function () {
          this.where('profile_id', currentUser.profile_id);
        };
      }

      query.andWhere(function () {
        this.whereIn('contest_id', judgedContestIdsQuery).orWhere(function () {
          profileCondition.call(this);
        });
      });
    }

    query.orderBy('id', 'asc');
    const items = await query;

    const contestId = normalizeFilterValue(filterParams.contest_id);
    const contestIds = Array.isArray(contestId) ? contestId : [contestId];

    if (items.length > 0) {
      const profileIds = Array.from(new Set(items.map(item => item.profile_id).filter(Boolean)));
      if (profileIds.length > 0 && contestIds.length > 0) {
        const photoCountRows = await global.knex('contest_result as cr')
          .join('image as i', 'cr.image_id', 'i.id')
          .select('i.profile_id')
          .select(global.knex.raw('COUNT(*) as count'))
          .whereIn('cr.contest_id', contestIds)
          .whereIn('i.profile_id', profileIds)
          .groupBy('i.profile_id');

        const photoCountsByProfile = new Map(photoCountRows.map(row => [row.profile_id, Number(row.count)]));
        for (const item of items) {
          item.photo_count = photoCountsByProfile.get(item.profile_id) || 0;
        }
      } else {
        for (const item of items) {
          item.photo_count = 0;
        }
      }
    }

    const profileExpand = expand.includes('profile') || expand.some(item => item.startsWith('profile.'));
    const profileUserExpand = expand.includes('profile.user');
    const profileFotoclubExpand = expand.includes('profile.fotoclub');

    if (profileExpand && items.length > 0) {
      const profileIds = Array.from(new Set(items.map(item => item.profile_id).filter(Boolean)));
      const profiles = await global.knex('profile').whereIn('id', profileIds).select('*');
      const profilesById = new Map(profiles.map(profile => [profile.id, { ...profile }]));

      if (profileUserExpand) {
        // V-49: solo id y username (+ email para admin/delegado).
        const userRows = await global.knex('user')
          .whereIn('profile_id', profileIds)
          .select(getSafeUserColumns(currentUser, MINIMAL_USER_COLUMNS));
        const usersByProfileId = new Map(userRows.map(user => [user.profile_id, user]));
        let delegateFotoclubId = null;
        if (isDelegate) {
          const delegateProfile = await global.knex('profile').where({ id: currentUser.profile_id }).first();
          delegateFotoclubId = delegateProfile ? delegateProfile.fotoclub_id : null;
        }
        for (const profile of profilesById.values()) {
          const profileUser = usersByProfileId.get(profile.id);
          if (profileUser && isDelegate && (!delegateFotoclubId || Number(profile.fotoclub_id) !== Number(delegateFotoclubId))) {
            // Los concursos juzgados son visibles para todos: el delegado ve el email solo de su fotoclub.
            delete profileUser.email;
          }
          profile.user = profileUser || null;
        }
      }

      if (profileFotoclubExpand) {
        const fotoclubIds = Array.from(new Set(profiles
          .map(profile => profile.fotoclub_id)
          .filter(Boolean)));
        if (fotoclubIds.length > 0) {
          const fotoclubs = await global.knex('fotoclub')
            .whereIn('id', fotoclubIds)
            .select('*');
          const fotoclubsById = new Map(fotoclubs.map(fc => [fc.id, fc]));
          for (const profile of profilesById.values()) {
            profile.fotoclub = profile.fotoclub_id ? fotoclubsById.get(profile.fotoclub_id) || null : null;
          }
        } else {
          for (const profile of profilesById.values()) {
            profile.fotoclub = null;
          }
        }
      }

      // Concursos juzgados visibles para todos: no exponer DNI de otros participantes
      // (solo admin, el propio perfil o delegado del mismo fotoclub).
      if (!isAdmin) {
        let ownFotoclubId = null;
        if (isDelegate) {
          const ownProfile = await global.knex('profile').where({ id: currentUser.profile_id }).first();
          ownFotoclubId = ownProfile ? ownProfile.fotoclub_id : null;
        }
        for (const profile of profilesById.values()) {
          const isOwn = Number(profile.id) === Number(currentUser.profile_id);
          const sameFotoclub = isDelegate && ownFotoclubId && Number(profile.fotoclub_id) === Number(ownFotoclubId);
          if (!isOwn && !sameFotoclub) delete profile.dni;
        }
      }

      for (const item of items) {
        item.profile = profilesById.get(item.profile_id) || null;
      }
    }

    await logAction(req, `Consulta de profile-contest - ${req.user.username}`, { filter: filterParams, expand, role: roleGet });

    res.json({ items });
  } catch (error) {
    console.error('Error en GET /profile-contest:', error);
    return res.status(500).json({ success: false, message: 'Error al obtener profile_contest', error: error.message });
  }
});

router.post('/', authMiddleware, writeProtection, async (req, res) => {
  const { profile_id, contest_id, category_id } = req.body;

  if (!profile_id || !contest_id) {
    return res.status(400).json({ success: false, message: 'profile_id y contest_id son requeridos' });
  }

  try {
    const currentUser = req.user;
    const isAdmin = String(currentUser.role_id) === '1';
    const isDelegate = String(currentUser.role_id) === '2';
    const isConcursante = String(currentUser.role_id) === '3';

    if (isAdmin && Number(profile_id) === Number(currentUser.profile_id)) {
      return res.status(403).json({ success: false, message: 'Un administrador no puede inscribirse a sí mismo' });
    }

    if (isConcursante && Number(profile_id) !== Number(currentUser.profile_id)) {
      return res.status(403).json({ success: false, message: 'No puede inscribir un perfil que no le pertenece' });
    }

    if (isDelegate) {
      const currentProfile = await global.knex('profile').where({ id: currentUser.profile_id }).first();
      const fotoclubId = currentProfile ? currentProfile.fotoclub_id : null;
      if (fotoclubId) {
        const targetProfile = await global.knex('profile').where({ id: profile_id }).first();
        if (!targetProfile || Number(targetProfile.fotoclub_id) !== Number(fotoclubId)) {
          return res.status(403).json({ success: false, message: 'No puede inscribir un perfil fuera de su fotoclub' });
        }
      } else {
        return res.status(403).json({ success: false, message: 'No tiene fotoclub asignado' });
      }
    }

    const contest = await global.knex('contest').where({ id: contest_id }).first();
    if (contest && (contest.is_judging === 1 || contest.is_judging === true || String(contest.is_judging) === '1')) {
      return res.json({ success: false, message: 'No se puede inscribir: el concurso está en etapa de juzgamiento' });
    }

    const existing = await global.knex('profile_contest')
      .where({ profile_id, contest_id }).first();
    if (existing) {
      return res.status(409).json({ success: false, message: 'El perfil ya está inscrito en este concurso' });
    }

    const userForProfile = await global.knex('user').where({ profile_id }).first();
    if (userForProfile) {
      const isJudge = await global.knex('contest_judge')
        .where({ contest_id, user_id: userForProfile.id })
        .first();
      if (isJudge) {
        return res.status(403).json({ success: false, message: 'Un juez del concurso no puede inscribirse como participante' });
      }
    }

    const id = await insertAndGetId(global.knex, 'profile_contest', {
      profile_id,
      contest_id,
      category_id: category_id || null
    });
    actualizarIndiceImagenes({ profile_id: Number(profile_id), contest_id: Number(contest_id) });

    let item = await global.knex('profile_contest').where({ id }).first();

    const expand = String(req.query.expand || '')
      .split(',')
      .map(e => e.trim())
      .filter(Boolean);

    const categoryExpand = expand.includes('category');
    const profileExpand = expand.includes('profile') || expand.some(e => e.startsWith('profile.'));
    const profileUserExpand = expand.includes('profile.user');
    const profileFotoclubExpand = expand.includes('profile.fotoclub');

    if (categoryExpand && item.category_id) {
      item.category = await global.knex('category').where({ id: item.category_id }).first() || null;
    }

    if (profileExpand && item.profile_id) {
      const profile = await global.knex('profile').where({ id: item.profile_id }).first();
      if (profile) {
        if (profileUserExpand) {
          profile.user = await global.knex('user').where({ profile_id: profile.id }).select(getSafeUserColumns(currentUser, MINIMAL_USER_COLUMNS)).first() || null;
        }
        if (profileFotoclubExpand && profile.fotoclub_id) {
          profile.fotoclub = await global.knex('fotoclub').where({ id: profile.fotoclub_id }).first() || null;
        }
        item.profile = profile;
      }
    }

    await logAction(req, `Inscripción en concurso - ${req.user.username}`, JSON.stringify({ profile_id, contest_id, category_id }));

    res.status(201).json({ success: true, data: item });
  } catch (error) {
    if (error.code === '23505' || error.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ success: false, message: 'El perfil ya está inscrito en este concurso' });
    }
    console.error('Error en POST /profile-contest:', error);
    return res.status(500).json({ success: false, message: 'Error al inscribir perfil en concurso', error: error.message });
  }
});

router.delete('/:id', authMiddleware, writeProtection, async (req, res) => {
  try {
    const { id } = req.params;

    if (!id || isNaN(parseInt(id))) {
      return res.status(400).json({ success: false, message: 'ID inválido' });
    }

    const currentUser = req.user;
    const isAdmin = String(currentUser.role_id) === '1';
    const isDelegate = String(currentUser.role_id) === '2';
    const isConcursante = String(currentUser.role_id) === '3';

    const record = await global.knex('profile_contest').where({ id }).first();
    if (!record) {
      return res.status(404).json({ success: false, message: 'Inscripción no encontrada' });
    }

    const contest = await global.knex('contest').where({ id: record.contest_id }).first();
    if (contest && (contest.is_judging === 1 || contest.is_judging === true || String(contest.is_judging) === '1')) {
      return res.json({ success: false, message: 'No se puede eliminar la inscripción: el concurso está en etapa de juzgamiento' });
    }

    if (isConcursante && Number(record.profile_id) !== Number(currentUser.profile_id)) {
      return res.status(403).json({ success: false, message: 'No puede eliminar una inscripción que no le pertenece' });
    }

    if (isDelegate) {
      const currentProfile = await global.knex('profile').where({ id: currentUser.profile_id }).first();
      const fotoclubId = currentProfile ? currentProfile.fotoclub_id : null;
      if (fotoclubId) {
        const targetProfile = await global.knex('profile').where({ id: record.profile_id }).first();
        if (!targetProfile || Number(targetProfile.fotoclub_id) !== Number(fotoclubId)) {
          return res.status(403).json({ success: false, message: 'No puede eliminar inscripciones de perfiles fuera de su fotoclub' });
        }
      } else {
        return res.status(403).json({ success: false, message: 'No tiene fotoclub asignado' });
      }
    }

    await global.knex('profile_contest').where({ id }).del();
    actualizarIndiceImagenes({ profile_id: Number(record.profile_id), contest_id: Number(record.contest_id) });

    await logAction(req, `Eliminación de inscripción en concurso id=${id} - ${req.user.username}`, JSON.stringify(record));

    res.json({ success: true, message: 'Inscripción eliminada correctamente' });
  } catch (error) {
    if (error.code === '23503' || error.code === 'ER_ROW_IS_REFERENCED_2') {
      return res.status(409).json({ success: false, message: 'No se puede eliminar la inscripción porque tiene resultados asociados' });
    }
    console.error(`Error en DELETE /profile-contest/${req.params.id}:`, error);
    return res.status(500).json({ success: false, message: 'Error al eliminar inscripción', error: error.message });
  }
});

module.exports = router;
