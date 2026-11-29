import { getDbConnection, memoryStore, saveMemoryStore } from '../config/db.js';

const MAX_IMAGE_URL_LENGTH = 4 * 1024 * 1024; // data URLs from the Web Admin image picker

function formatShoeType(s) {
  return {
    id: s.id,
    name: s.name,
    description: s.description || '',
    badge: s.badge || '',
    materialCareNote: s.material_care_note || '',
    imageKey: s.image_key || null,
    imageUrl: s.image_url || null,
    isActive: Boolean(s.is_active ?? 1),
    sortOrder: Number(s.sort_order ?? 0),
    createdAt: s.created_at || null,
    updatedAt: s.updated_at || s.created_at || null,
  };
}

function sortShoeTypes(list) {
  return [...list].sort((a, b) => {
    const bySort = Number(a.sort_order ?? 0) - Number(b.sort_order ?? 0);
    if (bySort !== 0) return bySort;
    return new Date(a.created_at || 0).getTime() - new Date(b.created_at || 0).getTime();
  });
}

function slugify(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/shoes?$/i, '')
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 50);
}

async function loadAllShoeTypes() {
  const db = await getDbConnection();
  if (db) {
    const [rows] = await db.query('SELECT * FROM shoe_types ORDER BY sort_order ASC, created_at ASC');
    // Keep the in-memory copy current so normalizeShoeType() recognizes custom types.
    memoryStore.shoe_types = rows;
    return { db, rows };
  }
  return { db: null, rows: sortShoeTypes(memoryStore.shoe_types || []) };
}

/** Validate and clean an incoming create/update body. Returns { values, error }. */
function readShoeTypeBody(body, { partial }) {
  const values = {};
  if (!partial || body.name !== undefined) {
    const name = String(body.name || '').trim();
    if (!name) return { error: 'Shoe type name is required.' };
    if (name.length > 100) return { error: 'Shoe type name must be 100 characters or fewer.' };
    values.name = name;
  }
  const textFields = [
    ['description', 'description', 255],
    ['badge', 'badge', 60],
    ['materialCareNote', 'material_care_note', 255],
    ['imageKey', 'image_key', 60],
  ];
  for (const [bodyKey, column, max] of textFields) {
    if (body[bodyKey] !== undefined) {
      const text = body[bodyKey] === null ? '' : String(body[bodyKey]).trim();
      if (text.length > max) return { error: `${bodyKey} must be ${max} characters or fewer.` };
      values[column] = text || null;
    }
  }
  if (body.imageUrl !== undefined) {
    const url = body.imageUrl === null ? '' : String(body.imageUrl).trim();
    if (url.length > MAX_IMAGE_URL_LENGTH) {
      return { error: 'Image is too large. Use an image under 3 MB.' };
    }
    if (url && !/^(https?:\/\/|\/|data:image\/(png|jpe?g|webp|gif);base64,)/i.test(url)) {
      return { error: 'Image must be an http(s) URL, a /shoes/ path or an uploaded PNG, JPG, WEBP or GIF.' };
    }
    values.image_url = url || null;
  }
  if (body.isActive !== undefined) values.is_active = body.isActive ? 1 : 0;
  if (body.sortOrder !== undefined) {
    const sort = Number(body.sortOrder);
    if (!Number.isFinite(sort)) return { error: 'Sort order must be a number.' };
    values.sort_order = Math.round(sort);
  }
  return { values };
}

/** GET /api/public/shoe-types — active types for the kiosk and landing page. */
export async function getPublicShoeTypes(req, res) {
  try {
    const { rows } = await loadAllShoeTypes();
    const active = rows.filter((s) => Boolean(s.is_active ?? 1)).map(formatShoeType);
    res.json({ success: true, count: active.length, shoeTypes: active });
  } catch (err) {
    console.error('[ShoeTypes] Error listing public shoe types:', err);
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
}

/** GET /api/admin/shoe-types — every type, active and inactive. */
export async function getAdminShoeTypes(req, res) {
  try {
    const { rows } = await loadAllShoeTypes();
    const list = rows.map(formatShoeType);
    res.json({ success: true, count: list.length, shoeTypes: list });
  } catch (err) {
    console.error('[ShoeTypes] Error listing admin shoe types:', err);
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
}

/** POST /api/admin/shoe-types */
export async function createAdminShoeType(req, res) {
  try {
    const { values, error } = readShoeTypeBody(req.body || {}, { partial: false });
    if (error) return res.status(400).json({ success: false, message: error });

    const { db, rows } = await loadAllShoeTypes();
    const nameTaken = rows.some((s) => String(s.name).toLowerCase() === values.name.toLowerCase());
    if (nameTaken) {
      return res.status(409).json({ success: false, message: `A shoe type named "${values.name}" already exists.` });
    }

    const base = slugify(req.body?.id || values.name) || 'shoe-type';
    let id = base;
    let n = 2;
    while (rows.some((s) => s.id === id)) {
      id = `${base}-${n}`;
      n += 1;
    }

    const nowIso = new Date().toISOString();
    const maxSort = rows.reduce((m, s) => Math.max(m, Number(s.sort_order || 0)), 0);
    const record = {
      id,
      name: values.name,
      description: values.description ?? null,
      badge: values.badge ?? null,
      material_care_note: values.material_care_note ?? null,
      image_key: values.image_key ?? null,
      image_url: values.image_url ?? null,
      is_active: values.is_active ?? 1,
      sort_order: values.sort_order ?? maxSort + 1,
      created_at: nowIso,
      updated_at: nowIso,
    };

    if (db) {
      await db.query(
        `INSERT INTO shoe_types (id, name, description, badge, material_care_note, image_key, image_url, is_active, sort_order)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          record.id,
          record.name,
          record.description,
          record.badge,
          record.material_care_note,
          record.image_key,
          record.image_url,
          record.is_active,
          record.sort_order,
        ]
      );
      await loadAllShoeTypes();
    } else {
      memoryStore.shoe_types.push(record);
      saveMemoryStore();
    }

    res.status(201).json({ success: true, message: 'Shoe type created.', shoeType: formatShoeType(record) });
  } catch (err) {
    console.error('[ShoeTypes] Error creating shoe type:', err);
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
}

async function applyShoeTypeUpdate(id, values) {
  const { db, rows } = await loadAllShoeTypes();
  const existing = rows.find((s) => s.id === id);
  if (!existing) return { status: 404, message: 'Shoe type not found.' };

  if (values.name) {
    const clash = rows.some(
      (s) => s.id !== id && String(s.name).toLowerCase() === values.name.toLowerCase()
    );
    if (clash) return { status: 409, message: `A shoe type named "${values.name}" already exists.` };
  }

  const columns = Object.keys(values);
  if (columns.length === 0) return { status: 400, message: 'No fields to update.' };

  if (db) {
    await db.query(
      `UPDATE shoe_types SET ${columns.map((c) => `\`${c}\` = ?`).join(', ')} WHERE id = ?`,
      [...columns.map((c) => values[c]), id]
    );
    const { rows: fresh } = await loadAllShoeTypes();
    return { record: fresh.find((s) => s.id === id) };
  }

  Object.assign(existing, values, { updated_at: new Date().toISOString() });
  saveMemoryStore();
  return { record: existing };
}

/** PUT /api/admin/shoe-types/:id */
export async function updateAdminShoeType(req, res) {
  try {
    const { values, error } = readShoeTypeBody(req.body || {}, { partial: true });
    if (error) return res.status(400).json({ success: false, message: error });
    const result = await applyShoeTypeUpdate(req.params.id, values);
    if (!result.record) return res.status(result.status).json({ success: false, message: result.message });
    res.json({ success: true, message: 'Shoe type updated.', shoeType: formatShoeType(result.record) });
  } catch (err) {
    console.error('[ShoeTypes] Error updating shoe type:', err);
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
}

/** PATCH /api/admin/shoe-types/:id/status — body { isActive } (omit to toggle). */
export async function toggleAdminShoeTypeStatus(req, res) {
  try {
    const { rows } = await loadAllShoeTypes();
    const existing = rows.find((s) => s.id === req.params.id);
    if (!existing) return res.status(404).json({ success: false, message: 'Shoe type not found.' });
    const next =
      req.body?.isActive !== undefined ? Boolean(req.body.isActive) : !Boolean(existing.is_active ?? 1);
    const result = await applyShoeTypeUpdate(req.params.id, { is_active: next ? 1 : 0 });
    if (!result.record) return res.status(result.status).json({ success: false, message: result.message });
    res.json({
      success: true,
      message: next ? 'Shoe type activated.' : 'Shoe type deactivated.',
      shoeType: formatShoeType(result.record),
    });
  } catch (err) {
    console.error('[ShoeTypes] Error toggling shoe type:', err);
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
}

/** DELETE /api/admin/shoe-types/:id */
export async function deleteAdminShoeType(req, res) {
  try {
    const { db, rows } = await loadAllShoeTypes();
    const existing = rows.find((s) => s.id === req.params.id);
    if (!existing) return res.status(404).json({ success: false, message: 'Shoe type not found.' });

    if (db) {
      await db.query('DELETE FROM shoe_types WHERE id = ?', [req.params.id]);
      await loadAllShoeTypes();
    } else {
      memoryStore.shoe_types = memoryStore.shoe_types.filter((s) => s.id !== req.params.id);
      saveMemoryStore();
    }
    res.json({ success: true, message: `Shoe type "${existing.name}" deleted.` });
  } catch (err) {
    console.error('[ShoeTypes] Error deleting shoe type:', err);
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
}
