import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = process.env.VITE_SUPABASE_URL || 'https://wooighmdckuoebsuegzz.supabase.co';
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Indvb2lnaG1kY2t1b2Vic3VlZ3p6Iiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImlhdCI6MTc3MjY5MTgwNywiZXhwIjoyMDg4MjY3ODA3fQ.isLQcKDpXplyE9YDjgub4UOhnfBorngVvVRALuQ8aJA';

const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const isUuid = (val) => Boolean(val && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val));

function withTimeout(promise, ms = 7500) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error('Database upstream timeout')), ms)),
  ]);
}

// Known HTE mappings for automatic linking
const KNOWN_HTES = {
  'chmsu': {
    id: '95558630-499b-4aac-b869-ba64b0694e8c',
    companyName: 'CHMSU',
    supervisorName: 'Jhey Ree',
  },
  'printing services': {
    id: '95558630-499b-4aac-b869-ba64b0694e8c',
    companyName: 'CHMSU',
    supervisorName: 'Jhey Ree',
  },
  'concentrix': {
    id: '89405c66-015c-407a-937b-71ab37b829d7',
    companyName: 'Concentrix',
    supervisorName: 'Jhey Ree C Ebro',
  },
};

function sanitizeDocuments(docs) {
  if (!docs || typeof docs !== 'object') return {};
  const clean = {};
  for (const [key, val] of Object.entries(docs)) {
    if (val && typeof val === 'object') {
      const dataUrl = typeof val.dataUrl === 'string' ? val.dataUrl : '';
      const fileUrl = typeof val.fileUrl === 'string' ? val.fileUrl : '';

      const isBadUrl = (u) =>
        !u ||
        typeof u !== 'string' ||
        u.includes('NoSuchKey') ||
        u.includes('NoSuchBucket') ||
        u.includes('Bucket not found') ||
        u.includes('statusCode') ||
        u.includes('documents/unassigned/moa_');

      const validDataUrl = isBadUrl(dataUrl) ? '' : dataUrl;
      const validFileUrl = isBadUrl(fileUrl) ? '' : fileUrl;

      const httpUrl =
        (validFileUrl.startsWith('http://') || validFileUrl.startsWith('https://') ? validFileUrl : '') ||
        (validDataUrl.startsWith('http://') || validDataUrl.startsWith('https://') ? validDataUrl : '');

      let resolvedUrl = httpUrl;
      if (!resolvedUrl) {
        if (validDataUrl.startsWith('data:') && validDataUrl.length < 50000) {
          resolvedUrl = validDataUrl;
        } else if (validFileUrl.startsWith('data:') && validFileUrl.length < 50000) {
          resolvedUrl = validFileUrl;
        }
      }

      let sanitizedFiles = undefined;
      if (Array.isArray(val.files) && val.files.length > 0) {
        sanitizedFiles = val.files.map((f, idx) => {
          const fData = typeof f?.dataUrl === 'string' && !isBadUrl(f.dataUrl) ? f.dataUrl : '';
          const fUrl = typeof f?.fileUrl === 'string' && !isBadUrl(f.fileUrl) ? f.fileUrl : '';
          const fHttp =
            (fUrl.startsWith('http://') || fUrl.startsWith('https://') ? fUrl : '') ||
            (fData.startsWith('http://') || fData.startsWith('https://') ? fData : '');
          let fResolved = fHttp;
          if (!fResolved) {
            if (fData.startsWith('data:') && fData.length < 50000) fResolved = fData;
            else if (fUrl.startsWith('data:') && fUrl.length < 50000) fResolved = fUrl;
          }
          return {
            id: f?.id || `file-${idx}`,
            name: f?.name || `file_${idx + 1}`,
            size: f?.size || 0,
            fileType: f?.fileType || 'application/octet-stream',
            uploadedAt: f?.uploadedAt || val.uploadedAt || new Date().toISOString(),
            fileUrl: fHttp || fResolved,
            dataUrl: fResolved,
          };
        });
      }

      clean[key] = {
        name: val.name || 'document',
        ...(val.title ? { title: val.title } : {}),
        size: val.size,
        fileType: val.fileType || 'application/pdf',
        uploadedAt: val.uploadedAt || new Date().toISOString(),
        status: val.status || 'pending',
        dataUrl: resolvedUrl,
        fileUrl: httpUrl || resolvedUrl,
        description: val.description || '',
        notes: val.notes || val.feedback || '',
        feedback: val.feedback || '',
        reviewedBy: val.reviewedBy || '',
        reviewedAt: val.reviewedAt || '',
        source: val.source || 'portal',
        ...(sanitizedFiles ? { files: sanitizedFiles } : {}),
      };
    } else {
      clean[key] = val;
    }
  }
  return clean;
}

async function mapUpdatesToDbPayload(updates) {
  const dbPayload = {};
  if (updates.name !== undefined) dbPayload.name = updates.name;
  if (updates.employeeId !== undefined || updates.employee_id !== undefined) {
    dbPayload.employee_id = updates.employeeId ?? updates.employee_id;
  }
  if (updates.email !== undefined) {
    dbPayload.email = String(updates.email).trim().toLowerCase();
  }
  if (updates.department !== undefined) dbPayload.department = updates.department;
  if (updates.position !== undefined) dbPayload.position = updates.position;
  if (updates.companyName !== undefined || updates.company_name !== undefined) {
    dbPayload.company_name = updates.companyName ?? updates.company_name;
  }
  if (updates.supervisorName !== undefined || updates.supervisor_name !== undefined) {
    dbPayload.supervisor_name = updates.supervisorName ?? updates.supervisor_name;
  }
  if (updates.schoolName !== undefined || updates.school_name !== undefined) {
    dbPayload.school_name = updates.schoolName ?? updates.school_name;
  }
  if (updates.campus !== undefined) dbPayload.campus = updates.campus;
  if (updates.course !== undefined) dbPayload.course = updates.course;
  if (updates.startDate !== undefined || updates.start_date !== undefined) {
    dbPayload.start_date = updates.startDate ?? updates.start_date;
  }
  if (updates.endDate !== undefined || updates.end_date !== undefined) {
    dbPayload.end_date = updates.endDate ?? updates.end_date;
  }
  if (updates.requiredHours !== undefined || updates.required_hours !== undefined) {
    dbPayload.required_hours = Number(updates.requiredHours ?? updates.required_hours);
  }
  if (updates.photo !== undefined) dbPayload.photo = updates.photo;
  if (updates.faceRegistered !== undefined || updates.face_registered !== undefined) {
    dbPayload.face_registered = updates.faceRegistered ?? updates.face_registered;
  }
  const rawDesc = updates.faceDescriptor ?? updates.face_descriptor;
  if (Array.isArray(rawDesc) && rawDesc.length === 128) {
    dbPayload.face_descriptor = rawDesc;
  }
  if (updates.active !== undefined) dbPayload.active = updates.active;
  if (updates.academicYear !== undefined || updates.academic_year !== undefined) {
    dbPayload.academic_year = updates.academicYear ?? updates.academic_year;
  }
  if (updates.applicationStatus !== undefined || updates.application_status !== undefined || updates.approvalStatus !== undefined) {
    dbPayload.application_status = updates.applicationStatus ?? updates.application_status ?? updates.approvalStatus;
  }
  if (updates.instructorId !== undefined || updates.instructor_id !== undefined) {
    const rawInst = updates.instructorId ?? updates.instructor_id;
    if (!rawInst) dbPayload.instructor_id = null;
    else if (isUuid(rawInst)) dbPayload.instructor_id = rawInst;
  }
  if (updates.hteId !== undefined || updates.hte_id !== undefined) {
    const rawHte = updates.hteId ?? updates.hte_id;
    if (!rawHte) dbPayload.hte_id = null;
    else if (isUuid(rawHte)) dbPayload.hte_id = rawHte;
  }
  if (updates.linkedAt !== undefined || updates.linked_at !== undefined) {
    dbPayload.linked_at = updates.linkedAt ?? updates.linked_at;
  }

  // Handle GPS & workplace locations
  let locObj = {};
  if (updates.registrationLocation !== undefined) {
    const loc = updates.registrationLocation;
    if (loc && typeof loc === 'object') {
      dbPayload.registration_lat = loc.lat ?? null;
      dbPayload.registration_lng = loc.lng ?? null;
      locObj = { ...loc };
      if (loc.address) dbPayload.registration_address = loc.address;
    } else if (loc === null) {
      dbPayload.registration_lat = null;
      dbPayload.registration_lng = null;
    }
  }
  if (updates.registration_lat !== undefined) dbPayload.registration_lat = updates.registration_lat;
  if (updates.registration_lng !== undefined) dbPayload.registration_lng = updates.registration_lng;
  if (updates.registrationAddress !== undefined || updates.registration_address !== undefined) {
    dbPayload.registration_address = updates.registrationAddress ?? updates.registration_address;
  }
  const regRadiusVal = updates.registrationRadius ?? updates.registration_radius ?? locObj.radius;
  if (regRadiusVal !== undefined) {
    locObj.radius = Math.max(20, Number(regRadiusVal));
  }
  if (updates.geofenceOverride !== undefined || updates.geofence_override !== undefined || locObj.geofenceOverride !== undefined) {
    locObj.geofenceOverride = updates.geofenceOverride ?? updates.geofence_override ?? locObj.geofenceOverride;
  }
  if (dbPayload.registration_lat != null) locObj.lat = Number(dbPayload.registration_lat);
  if (dbPayload.registration_lng != null) locObj.lng = Number(dbPayload.registration_lng);
  if (dbPayload.registration_address) locObj.address = dbPayload.registration_address;
  // Handle documents & document passes
  if (updates.documentsPassed !== undefined) {
    locObj.documentsPassed = Boolean(updates.documentsPassed);
  }
  if (updates.documentsStatus !== undefined) {
    locObj.documentsStatus = updates.documentsStatus;
  }
  if (updates.submittedDocuments !== undefined || updates.submitted_documents !== undefined || updates.documents !== undefined) {
    const rawDocs = updates.submittedDocuments || updates.submitted_documents || updates.documents;
    if (rawDocs && typeof rawDocs === 'object') {
      locObj.documents = sanitizeDocuments({
        ...(locObj.documents || {}),
        ...rawDocs,
      });
    }
  }

  if (typeof updates.section === 'string') locObj.section = updates.section.trim().replace(/\s+/g, ' ').slice(0, 50);

  const hasRegLocUpdates =
    Object.keys(locObj).length > 0 ||
    updates.registrationLocation !== undefined ||
    updates.registration_location !== undefined ||
    updates.geofenceOverride !== undefined ||
    updates.geofence_override !== undefined ||
    updates.documentsPassed !== undefined ||
    updates.documentsStatus !== undefined ||
    updates.submittedDocuments !== undefined ||
    updates.submitted_documents !== undefined;

  if (hasRegLocUpdates) {
    const baseLoc = typeof updates.registration_location === 'object' && updates.registration_location !== null
      ? updates.registration_location
      : {};
    dbPayload.registration_location = {
      ...baseLoc,
      ...locObj,
      documents: sanitizeDocuments({
        ...(baseLoc.documents || {}),
        ...(locObj.documents || {}),
      }),
    };
  }

  // Resolve HTE metadata
  if (dbPayload.company_name && !dbPayload.hte_id) {
    const normComp = String(dbPayload.company_name).trim().toLowerCase();
    for (const [key, known] of Object.entries(KNOWN_HTES)) {
      if (normComp.includes(key) || key.includes(normComp)) {
        dbPayload.hte_id = known.id;
        dbPayload.company_name = known.companyName;
        if (!dbPayload.supervisor_name) dbPayload.supervisor_name = known.supervisorName;
        break;
      }
    }
    // Dynamic fallback to host_supervisors table
    if (!dbPayload.hte_id && !normComp.includes('pending') && !normComp.includes('unassigned')) {
      try {
        const { data: host } = await supabase
          .from('host_supervisors')
          .select('id, company_name, name')
          .ilike('company_name', `%${normComp}%`)
          .limit(1)
          .maybeSingle();
        if (host) {
          dbPayload.hte_id = host.id;
          dbPayload.company_name = host.company_name;
          if (!dbPayload.supervisor_name) dbPayload.supervisor_name = host.name;
        }
      } catch (hErr) {
        console.warn('host_supervisors lookup error:', hErr);
      }
    }
  }

  // If hte_id is specified but company_name is missing
  if (dbPayload.hte_id && !dbPayload.company_name) {
    for (const known of Object.values(KNOWN_HTES)) {
      if (known.id === dbPayload.hte_id) {
        dbPayload.company_name = known.companyName;
        if (!dbPayload.supervisor_name) dbPayload.supervisor_name = known.supervisorName;
        break;
      }
    }
    if (!dbPayload.company_name && isUuid(dbPayload.hte_id)) {
      try {
        const { data: host } = await supabase
          .from('host_supervisors')
          .select('id, company_name, name')
          .eq('id', dbPayload.hte_id)
          .limit(1)
          .maybeSingle();
        if (host) {
          dbPayload.company_name = host.company_name;
          if (!dbPayload.supervisor_name) dbPayload.supervisor_name = host.name;
        }
      } catch (hErr) {
        console.warn('host_supervisors lookup error:', hErr);
      }
    }
  }

  return dbPayload;
}

function sendJson(res, statusCode, data) {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json');
  if (typeof res.status === 'function' && typeof res.json === 'function') {
    return res.status(statusCode).json(data);
  }
  return res.end(JSON.stringify(data));
}

async function parseBody(req) {
  if (req.body !== undefined && req.body !== null) {
    return typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
  }
  return new Promise((resolve) => {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch {
        resolve({});
      }
    });
    req.on('error', () => resolve({}));
  });
}

function parseQuery(req) {
  if (req.query && typeof req.query === 'object') return req.query;
  try {
    const url = new URL(req.url, 'http://localhost');
    return Object.fromEntries(url.searchParams.entries());
  } catch {
    return {};
  }
}

const EMP_LIGHT_COLS =
  'id, employee_id, email, name, department, position, company_name, supervisor_name, school_name, campus, course, start_date, end_date, required_hours, photo, face_registered, face_descriptor, active, academic_year, instructor_id, hte_id, application_status, registration_lat, registration_lng, registration_address, registration_location, created_at';
const HOST_LIGHT_COLS =
  'id, name, email, company_name, position, active, is_approved, created_at';

let _employeesListCache = { data: null, expiresAt: 0 };
let _bootstrapMetaCache = { data: null, expiresAt: 0 };

async function readStorageAccountsIndex() {
  try {
    const { data: blob, error } = await supabase.storage
      .from('face-photos')
      .download('settings/accounts_index.json');
    if (!error && blob) {
      const parsed = JSON.parse(await blob.text());
      if (parsed && typeof parsed === 'object') return parsed;
    }
  } catch {}
  return null;
}

async function syncStorageAccountsIndex() {
  try {
    const [empRes, hostRes] = await Promise.all([
      supabase
        .from('employees')
        .select(
          'id, employee_id, email, name, department, position, company_name, supervisor_name, school_name, campus, course, start_date, end_date, required_hours, photo, face_registered, active, academic_year, instructor_id, hte_id, application_status, registration_location, created_at'
        )
        .limit(1000),
      supabase.from('host_supervisors').select(HOST_LIGHT_COLS).limit(200),
    ]);
    if (empRes.error) return;
    const compactEmps = (empRes.data || []).map((e) => {
      const out = {};
      for (const [k, v] of Object.entries(e)) {
        if (v !== null && v !== undefined && v !== '') {
          if (k === 'photo' && String(v).startsWith('data:')) continue;
          if (k === 'registration_location' && v && typeof v === 'object') {
            out[k] = {
              section: v.section,
              lat: v.lat,
              lng: v.lng,
              radius: v.radius,
              address: v.address,
              documentsPassed: v.documentsPassed,
              documentsStatus: v.documentsStatus,
              documents: v.documents ? sanitizeDocuments(v.documents) : undefined,
            };
            continue;
          }
          out[k] = v;
        }
      }
      return out;
    });
    const payload = {
      updatedAt: new Date().toISOString(),
      employees: compactEmps,
      hostSupervisors: hostRes.data || [],
    };
    const buf = Buffer.from(JSON.stringify(payload), 'utf8');
    await supabase.storage.from('face-photos').upload('settings/accounts_index.json', buf, {
      contentType: 'application/json',
      cacheControl: '0',
      upsert: true,
    });
  } catch {}
}

function syncStorageAccountsIndexAsync() {
  syncStorageAccountsIndex().catch(() => {});
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With, Accept');

  if (req.method === 'OPTIONS') {
    res.statusCode = 200;
    return res.end();
  }

  try {
    const query = parseQuery(req);

    // GET: Fetch employees (supports ?includeMeta=1 to batch employees + hosts + zones + settings in 1 cached call!)
    if (req.method === 'GET') {
      const id = query?.id;
      const email = query?.email;
      const includeMeta = query?.includeMeta === '1' || query?.includeMeta === 'true';

      const forceFresh = query?.fresh === '1' || query?.fresh === 'true';

      if (includeMeta && !id && !email) {
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
        if (!forceFresh && _bootstrapMetaCache.data && _bootstrapMetaCache.expiresAt > Date.now()) {
          return sendJson(res, 200, _bootstrapMetaCache.data);
        }
        try {
          const [empRes, hostRes, zoneRes, setRes] = await withTimeout(
            Promise.all([
              supabase.from('employees').select(EMP_LIGHT_COLS).order('created_at', { ascending: false }).limit(1000),
              supabase.from('host_supervisors').select(HOST_LIGHT_COLS).limit(200),
              supabase.from('geofence_zones').select('id, name, address, lat, lng, radius, active, employee_id, user_type, created_at').limit(300),
              supabase.from('app_settings').select('*').limit(1).maybeSingle(),
            ]),
            5500
          );
          if (!empRes?.error && Array.isArray(empRes?.data)) {
            const payload = {
              employees: empRes.data,
              hostSupervisors: hostRes?.data || [],
              geofenceZones: zoneRes?.data || [],
              settings: setRes?.data || null,
            };
            _employeesListCache = { data: empRes.data, expiresAt: Date.now() + 30000 };
            _bootstrapMetaCache = { data: payload, expiresAt: Date.now() + 30000 };
            return sendJson(res, 200, payload);
          }
        } catch (metaErr) {
          console.warn('api/employees includeMeta fallback notice:', metaErr?.message || metaErr);
        }
        // Serve stale memory cache or Storage accounts_index.json if DB is temporarily busy
        if (_bootstrapMetaCache.data) {
          return sendJson(res, 200, _bootstrapMetaCache.data);
        }
        const idx = await readStorageAccountsIndex();
        return sendJson(res, 200, {
          employees: idx?.employees || [],
          hostSupervisors: idx?.hostSupervisors || [],
          geofenceZones: [],
          settings: null,
        });
      }

      if (!id && !email && !forceFresh && _employeesListCache.data && _employeesListCache.expiresAt > Date.now()) {
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
        return sendJson(res, 200, _employeesListCache.data);
      }
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');

      let queryBuilder = supabase.from('employees').select(EMP_LIGHT_COLS);
      if (id) {
        if (isUuid(id)) {
          queryBuilder = queryBuilder.eq('id', id).limit(1);
        } else {
          queryBuilder = queryBuilder.eq('employee_id', id).limit(1);
        }
      } else if (email) {
        queryBuilder = queryBuilder.eq('email', email.trim().toLowerCase()).limit(1);
      } else {
        queryBuilder = queryBuilder.order('created_at', { ascending: false }).limit(1000);
      }

      let data = [];
      let dbFailed = false;
      try {
        const queryRes = await withTimeout(queryBuilder, 5500);
        if (queryRes?.error) {
          console.warn('api/employees GET error:', queryRes.error.message);
          dbFailed = true;
        } else {
          data = queryRes?.data || [];
        }
      } catch (getErr) {
        console.warn('api/employees GET timeout/failure:', getErr.message);
        dbFailed = true;
      }

      // Case-insensitive email fallback if exact lowercase match returned empty while DB is healthy
      if (!dbFailed && (!data || data.length === 0) && email) {
        try {
          const { data: ilikeRows } = await withTimeout(
            supabase.from('employees').select(EMP_LIGHT_COLS).ilike('email', email.trim().toLowerCase()).limit(1),
            3500
          );
          if (ilikeRows && ilikeRows.length > 0) data = ilikeRows;
        } catch {}
      }

      // Resilient Storage index fallback when PostgREST/Database is unhealthy or slow
      if (dbFailed) {
        const idx = await readStorageAccountsIndex();
        if (idx && Array.isArray(idx.employees)) {
          if (id) {
            data = idx.employees.filter((e) => e.id === id || e.employee_id === id);
          } else if (email) {
            const target = email.trim().toLowerCase();
            data = idx.employees.filter((e) => e.email && String(e.email).trim().toLowerCase() === target);
            if (data.length === 0 && Array.isArray(idx.hostSupervisors)) {
              const h = idx.hostSupervisors.find((s) => s.email && String(s.email).trim().toLowerCase() === target);
              if (h) {
                return sendJson(res, 200, [{
                  id: h.id,
                  employee_id: h.id,
                  name: h.name,
                  email: h.email,
                  company_name: h.company_name,
                  is_approved: h.is_approved ?? true,
                  active: h.active ?? true,
                  position: h.position || 'HTE Representative',
                  role: 'hte',
                  is_host_supervisor: true,
                }]);
              }
            }
          } else {
            data = idx.employees;
          }
          return sendJson(res, 200, data || []);
        }
        return sendJson(res, 200, []);
      }

      // Fast cross-lookup for HTE host supervisors if not found in employees
      if ((!data || data.length === 0) && email) {
        try {
          const cleanEmail = email.trim().toLowerCase();
          const { data: hostData } = await withTimeout(
            supabase.from('host_supervisors').select(HOST_LIGHT_COLS).eq('email', cleanEmail).limit(1),
            3500
          );
          if (hostData && hostData.length > 0) {
            const h = hostData[0];
            return sendJson(res, 200, [{
              id: h.id,
              employee_id: h.id,
              name: h.name,
              email: h.email,
              company_name: h.company_name,
              is_approved: h.is_approved ?? true,
              active: h.active ?? true,
              position: h.position || 'HTE Representative',
              role: 'hte',
              is_host_supervisor: true,
            }]);
          }
        } catch (hErr) {
          console.warn('host_supervisors cross-lookup notice:', hErr);
        }
      }

      if (!id && !email && Array.isArray(data) && data.length > 0) {
        _employeesListCache = { data, expiresAt: Date.now() + 30000 };
      }

      return sendJson(res, 200, data || []);
    }

    // POST / PUT: Update or Upsert employee
    if (req.method === 'POST' || req.method === 'PUT') {
      _bootstrapMetaCache = { data: null, expiresAt: 0 };
      _employeesListCache = { data: null, expiresAt: 0 };
      const body = await parseBody(req);
      const targetId = body.id || query?.id;
      const updates = body.updates || body;

      // Handle batch / bulk updates (preserves each trainee's existing registration_location.documents & pass status!)
      if (body.traineeIds && Array.isArray(body.traineeIds) && body.traineeIds.length > 0) {
        const dbPayload = await mapUpdatesToDbPayload(updates);
        const ids = body.traineeIds.filter(Boolean);
        const uuidIds = ids.filter(isUuid);
        const nonUuidIds = ids.filter((id) => !isUuid(id));

        let existingRows = [];
        if (dbPayload.registration_location) {
          try {
            const fetchPromises = [];
            if (uuidIds.length > 0) {
              fetchPromises.push(supabase.from('employees').select('id, employee_id, registration_location').in('id', uuidIds));
            }
            if (nonUuidIds.length > 0) {
              fetchPromises.push(supabase.from('employees').select('id, employee_id, registration_location').in('employee_id', nonUuidIds));
            }
            const fetched = await withTimeout(Promise.all(fetchPromises), 5000);
            for (const r of fetched) {
              if (Array.isArray(r?.data)) existingRows.push(...r.data);
            }
          } catch {}
        }

        // Batch updates must preserve individual registration sections.
        if (dbPayload.registration_location) delete dbPayload.registration_location.section;
        const promises = [];
        if (dbPayload.registration_location && existingRows.length > 0) {
          for (const row of existingRows) {
            const curLoc =
              typeof row.registration_location === 'object' && row.registration_location !== null
                ? row.registration_location
                : {};
            const mergedLoc = {
              ...curLoc,
              ...dbPayload.registration_location,
              documents: curLoc.documents ? sanitizeDocuments(curLoc.documents) : (dbPayload.registration_location.documents || undefined),
              documentsPassed:
                updates.documentsPassed !== undefined
                  ? Boolean(updates.documentsPassed)
                  : (curLoc.documentsPassed !== undefined ? curLoc.documentsPassed : true),
              documentsStatus:
                updates.documentsStatus !== undefined
                  ? updates.documentsStatus
                  : (curLoc.documentsStatus || 'passed'),
            };
            promises.push(
              supabase
                .from('employees')
                .update({ ...dbPayload, registration_location: mergedLoc })
                .eq('id', row.id)
            );
          }
        } else {
          const safeBatchPayload = { ...dbPayload };
          if (safeBatchPayload.registration_location) {
            delete safeBatchPayload.registration_location;
          }
          if (uuidIds.length > 0) {
            promises.push(supabase.from('employees').update(safeBatchPayload).in('id', uuidIds));
          }
          if (nonUuidIds.length > 0) {
            promises.push(supabase.from('employees').update(safeBatchPayload).in('employee_id', nonUuidIds));
          }
        }

        let results = [];
        try {
          results = await withTimeout(Promise.all(promises), 7500);
        } catch (bErr) {
          console.warn('Batch update employees timeout:', bErr.message);
          return sendJson(res, 503, { success: false, count: ids.length, updated: dbPayload, warning: 'Database slow' });
        }
        const error = results.find((r) => r.error)?.error;
        if (error) {
          console.warn('Batch update employees error:', error.message);
          return sendJson(res, 500, { success: false, warning: error.message, count: ids.length });
        }
        syncAccountsIndex();
        return sendJson(res, 200, { success: true, count: ids.length, updated: dbPayload });
      }

      const targetEmail = updates.email || body.email;
      const targetEmpId = updates.employeeId || updates.employee_id || body.employeeId || body.employee_id;

      if (!targetId && !targetEmail && !targetEmpId) {
        return sendJson(res, 400, { error: 'Missing employee identifier (id, employeeId, or email)' });
      }

      const dbPayload = await mapUpdatesToDbPayload(updates);

      // 1. Fetch existing employee to merge location and document passes
      let empQuery = supabase.from('employees').select('id, employee_id, email, name, registration_location').limit(1);
      if (targetId && isUuid(targetId)) {
        empQuery = empQuery.eq('id', targetId);
      } else if (targetEmail) {
        empQuery = empQuery.eq('email', String(targetEmail).trim().toLowerCase());
      } else if (targetEmpId) {
        empQuery = empQuery.eq('employee_id', String(targetEmpId).trim());
      } else if (targetId) {
        empQuery = empQuery.eq('employee_id', String(targetId).trim());
      }
      const { data: existingRows, error: lookupError } = await empQuery;
      if (lookupError && dbPayload.registration_location) {
        return sendJson(res, 503, { success: false, error: 'Could not verify the registered section' });
      }
      const existingEmp = existingRows?.[0];
      const targetEmpUuid = existingEmp?.id || (targetId && isUuid(targetId) ? targetId : null);

      if (existingEmp && dbPayload.registration_location) {
        const curLoc = typeof existingEmp.registration_location === 'object' && existingEmp.registration_location !== null
          ? existingEmp.registration_location
          : {};
        // Registration can fill a missing section, but profile updates cannot replace one.
        if (curLoc.section) delete dbPayload.registration_location.section;
        const explicitDocsProvided = updates.submittedDocuments !== undefined;
        dbPayload.registration_location = {
          ...curLoc,
          ...dbPayload.registration_location,
          documents: explicitDocsProvided
            ? sanitizeDocuments(dbPayload.registration_location.documents || {})
            : sanitizeDocuments({
                ...(curLoc.documents || {}),
                ...(dbPayload.registration_location.documents || {}),
              }),
          documentsPassed: dbPayload.registration_location.documentsPassed !== undefined
            ? dbPayload.registration_location.documentsPassed
            : (curLoc.documentsPassed !== undefined ? curLoc.documentsPassed : false),
          documentsStatus: dbPayload.registration_location.documentsStatus !== undefined
            ? dbPayload.registration_location.documentsStatus
            : (curLoc.documentsStatus || 'pending'),
        };
      }

      // 2. Perform employee update
      let updateQuery = supabase.from('employees').update(dbPayload);
      if (targetEmpUuid) {
        updateQuery = updateQuery.eq('id', targetEmpUuid);
      } else if (targetEmail) {
        updateQuery = updateQuery.eq('email', String(targetEmail).trim().toLowerCase());
      } else if (targetEmpId) {
        updateQuery = updateQuery.eq('employee_id', String(targetEmpId).trim());
      } else if (targetId) {
        updateQuery = updateQuery.eq('employee_id', String(targetId).trim());
      }

      let data = null;
      let error = null;
      try {
        const updateRes = await withTimeout(updateQuery.select(), 7500);
        data = updateRes?.data;
        error = updateRes?.error;
      } catch (tErr) {
        console.warn('api/employees update timeout:', tErr.message);
        return sendJson(res, 503, { success: false, warning: 'Database slow', updated: dbPayload });
      }

      if (error) {
        console.warn('api/employees update error:', error.message);
        return sendJson(res, 500, { success: false, warning: error.message, updated: dbPayload });
      }

      // 3. Sync documents into dedicated documents table in background (2 bulk queries instead of 20 sequential awaits)
      if (targetEmpUuid && updates.submittedDocuments !== undefined && dbPayload.registration_location?.documents) {
        const docEntries = Object.entries(dbPayload.registration_location.documents);
        const rowsToInsert = [];
        for (const [docKey, docVal] of docEntries) {
          if (docVal && typeof docVal === 'object') {
            const fileName = docVal.name || `${docKey}.pdf`;
            const rawPath = docVal.fileUrl || docVal.dataUrl || '';
            const filePath = (typeof rawPath === 'string' && (rawPath.startsWith('http://') || rawPath.startsWith('https://')))
              ? rawPath
              : '';
            if (filePath) {
              rowsToInsert.push({
                employee_id: targetEmpUuid,
                file_name: fileName,
                file_path: filePath,
                file_type: docVal.fileType || 'application/pdf',
                file_size: docVal.size || 0,
                created_at: docVal.uploadedAt || new Date().toISOString(),
              });
            }
          }
        }
        if (rowsToInsert.length > 0) {
          Promise.resolve()
            .then(async () => {
              await supabase.from('documents').delete().eq('employee_id', targetEmpUuid).in('file_name', rowsToInsert.map((r) => r.file_name));
              await supabase.from('documents').insert(rowsToInsert);
            })
            .catch((syncErr) => console.warn('Sync to documents table notice:', syncErr));
        }
      }

      // 4. If no rows updated and no existing employee, attempt an insert
      if (!data || data.length === 0) {
        if (!existingEmp && dbPayload.name) {
          const insertPayload = {
            ...(targetId && isUuid(targetId) ? { id: targetId } : {}),
            ...dbPayload,
          };
          const { data: inserted, error: insertError } = await supabase
            .from('employees')
            .insert([insertPayload])
            .select();

          if (insertError) {
            console.error('api/employees insert error:', insertError);
            return sendJson(res, 500, { error: insertError.message });
          }
          _employeesListCache = { data: null, expiresAt: 0 };
          syncStorageAccountsIndexAsync();
          return sendJson(res, 200, { success: true, data: inserted });
        }
        return sendJson(res, 200, { success: true, data: existingEmp ? [existingEmp] : [] });
      }

      _employeesListCache = { data: null, expiresAt: 0 };
      _bootstrapMetaCache = { data: null, expiresAt: 0 };
      syncStorageAccountsIndexAsync();
      return sendJson(res, 200, { success: true, data });
    }

    // DELETE: Permanently delete employee from SQL, Supabase Auth (auth.users), and accounts_index.json
    if (req.method === 'DELETE') {
      _employeesListCache = { data: null, expiresAt: 0 };
      _bootstrapMetaCache = { data: null, expiresAt: 0 };
      const id = query?.id || (typeof req.body === 'string' ? JSON.parse(req.body)?.id : req.body?.id);
      const emailHint = String(query?.email || '').trim().toLowerCase();
      if (!id && !emailHint) {
        return sendJson(res, 400, { error: 'Missing employee id' });
      }

      // 1. Resolve existing employee UUID & email before deleting so we can also revoke their Supabase Auth user
      let targetUuid = isUuid(id) ? id : null;
      let targetEmail = emailHint;
      let targetEmpCode = !isUuid(id) ? id : null;
      try {
        let findQuery = supabase.from('employees').select('id, employee_id, email').limit(1);
        if (targetUuid) findQuery = findQuery.eq('id', targetUuid);
        else if (id) findQuery = findQuery.eq('employee_id', id);
        else findQuery = findQuery.eq('email', targetEmail);
        const { data: foundRow } = await findQuery.maybeSingle();
        if (foundRow) {
          targetUuid = foundRow.id || targetUuid;
          targetEmpCode = foundRow.employee_id || targetEmpCode;
          if (foundRow.email) targetEmail = String(foundRow.email).trim().toLowerCase();
        }
      } catch {}

      // 2. Delete from employees table (and host_supervisors if applicable)
      let deleteQuery = supabase.from('employees').delete();
      if (targetUuid) {
        deleteQuery = deleteQuery.eq('id', targetUuid);
      } else if (id) {
        deleteQuery = deleteQuery.eq('employee_id', id);
      } else {
        deleteQuery = deleteQuery.eq('email', targetEmail);
      }
      const { error } = await deleteQuery;
      if (error) {
        return sendJson(res, 500, { error: error.message });
      }

      try {
        if (targetUuid) await supabase.from('host_supervisors').delete().eq('id', targetUuid);
        else if (targetEmail) await supabase.from('host_supervisors').delete().eq('email', targetEmail);
      } catch {}

      // 3. Delete corresponding Supabase Auth user(s) so deleted accounts cannot log back in via Password or Google OAuth
      try {
        if (targetUuid) {
          await supabase.auth.admin.deleteUser(targetUuid).catch(() => {});
        }
        if (targetEmail) {
          const { data: listRes } = await supabase.auth.admin.listUsers({ perPage: 200 });
          const matchingAuthUsers = (listRes?.users || []).filter(
            (u) => u.email && String(u.email).trim().toLowerCase() === targetEmail && u.id !== targetUuid
          );
          for (const au of matchingAuthUsers) {
            await supabase.auth.admin.deleteUser(au.id).catch(() => {});
          }
        }
      } catch {}

      // 4. Purge from trainee_documents_store.json if present & MUST await syncStorageAccountsIndex() before Vercel freezes lambda!
      await Promise.all([
        syncStorageAccountsIndex(),
        (async () => {
          try {
            const { data: docBlob } = await supabase.storage.from('face-photos').download('settings/trainee_documents_store.json');
            if (docBlob) {
              const store = JSON.parse(await docBlob.text()) || {};
              let changed = false;
              for (const k of [targetUuid, targetEmpCode, id].filter(Boolean)) {
                if (k in store) {
                  delete store[k];
                  changed = true;
                }
              }
              if (changed) {
                await supabase.storage
                  .from('face-photos')
                  .upload('settings/trainee_documents_store.json', Buffer.from(JSON.stringify(store), 'utf8'), {
                    contentType: 'application/json',
                    cacheControl: '0',
                    upsert: true,
                  });
              }
            }
          } catch {}
        })(),
      ]);

      return sendJson(res, 200, { success: true, deletedId: targetUuid || id });
    }

    return sendJson(res, 405, { error: 'Method not allowed' });
  } catch (err) {
    console.error('api/employees exception:', err);
    return sendJson(res, 500, { error: err.message || 'Internal server error' });
  }
}
