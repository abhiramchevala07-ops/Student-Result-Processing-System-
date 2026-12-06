import { createClient } from '@supabase/supabase-js';

// ============================================================================
// VVITU Student Result Processing System (SRPS) — Frontend Data Layer
// Connects to Supabase PostgreSQL when VITE_SUPABASE_URL and
// VITE_SUPABASE_ANON_KEY are configured AND the normalized schema
// (supabase-schema.sql with the 9 actual courses) is applied.
// Otherwise, routes all operations through the Express backend (/api/*) which
// enforces real server-side authentication, RBAC, and faculty-course ownership,
// while transparently informing the user that Supabase persistence is pending.
//
// Security note: Auth bearer tokens for the Express backend are stored strictly
// in JavaScript memory (never in localStorage or sessionStorage).
// ============================================================================

const SUPABASE_CONFIG = {
  SUPABASE_URL: 'https://kuigewflzrofxymyxrvj.supabase.co',
  SUPABASE_ANON_KEY: 'sb_publishable_BRHJpd9WtQl2H7A52HGL3Q_lqZ5oTYF',
};

function isPlaceholder(val, placeholder) {
  return !val || !String(val).trim() || String(val).trim() === placeholder;
}

function normalizeUrlAndKey(rawA, rawB) {
  const a = String(rawA || '').trim();
  const b = String(rawB || '').trim();
  if (!a || !b) return { url: '', key: '' };
  if (/^https?:\/\//i.test(a) && !/^https?:\/\//i.test(b)) {
    return { url: a, key: b };
  }
  // Auto-correct if URL and Anon/Publishable Key were swapped in Secrets
  if (/^https?:\/\//i.test(b) && !/^https?:\/\//i.test(a)) {
    return { url: b, key: a };
  }
  return { url: '', key: '' };
}

function getSupabaseCredentials() {
  if (
    !isPlaceholder(SUPABASE_CONFIG.SUPABASE_URL, 'YOUR_SUPABASE_URL') &&
    !isPlaceholder(SUPABASE_CONFIG.SUPABASE_ANON_KEY, 'YOUR_SUPABASE_ANON_KEY')
  ) {
    const pair = normalizeUrlAndKey(SUPABASE_CONFIG.SUPABASE_URL, SUPABASE_CONFIG.SUPABASE_ANON_KEY);
    if (pair.url && pair.key) return pair;
  }

  const envUrl =
    typeof import.meta !== 'undefined' && import.meta.env
      ? import.meta.env.VITE_SUPABASE_URL || ''
      : '';
  const envKey =
    typeof import.meta !== 'undefined' && import.meta.env
      ? import.meta.env.VITE_SUPABASE_ANON_KEY || ''
      : '';

  if (
    !isPlaceholder(envUrl, 'YOUR_SUPABASE_URL') &&
    !isPlaceholder(envKey, 'YOUR_SUPABASE_ANON_KEY')
  ) {
    const pair = normalizeUrlAndKey(envUrl, envKey);
    if (pair.url && pair.key) return pair;
  }

  return { url: '', key: '' };
}

export const EXTERNAL_MARK_TAG = 'EXTERNAL_RAW_100';

export const EXAM_REGULATIONS = {
  internalMax: 60,
  externalRawMax: 100,
  externalWeight: 0.4,
  externalScaledMax: 40,
  totalMax: 100,
  minExternalRawPass: 35,
  minTotalPass: 40,
  summary:
    'Internal (/60) + Scaled External (Raw × 0.40 = /40) = Total (/100) · Min Pass: External ≥ 35/100 & Total ≥ 40/100 · Cohort Relative Grading (μ, σ)',
};

function round2(n) {
  return Math.round(Number(n) * 100) / 100;
}

export function gradeFromCohortStats(total, externalRaw, mean, sd) {
  if (
    total === null ||
    total === undefined ||
    Number.isNaN(Number(total)) ||
    externalRaw === null ||
    externalRaw === undefined ||
    Number.isNaN(Number(externalRaw))
  ) {
    return null;
  }
  const t = Number(total);
  const ext = Number(externalRaw);
  if (ext < EXAM_REGULATIONS.minExternalRawPass || t < EXAM_REGULATIONS.minTotalPass) {
    return 'F';
  }

  const m = Number.isFinite(Number(mean)) ? Number(mean) : 60;
  const s = Number.isFinite(Number(sd)) && Number(sd) > 0 ? Number(sd) : 10;

  const cutO = Math.max(75, Math.min(90, m + 1.5 * s));
  const cutAPlus = Math.max(68, Math.min(80, m + 1.0 * s));
  const cutA = Math.max(60, Math.min(70, m + 0.5 * s));
  const cutBPlus = Math.max(52, Math.min(62, m));
  const cutB = Math.max(46, Math.min(54, m - 0.5 * s));
  const cutC = Math.max(42, Math.min(46, m - 1.0 * s));

  if (t >= cutO) return 'O';
  if (t >= cutAPlus) return 'A+';
  if (t >= cutA) return 'A';
  if (t >= cutBPlus) return 'B+';
  if (t >= cutB) return 'B';
  if (t >= cutC) return 'C';
  return 'P';
}

export function computeCohortResults(rows) {
  const prelim = (rows || []).map((row) => {
    const internalRaw =
      row.internal !== null && row.internal !== undefined && row.internal !== ''
        ? Number(row.internal)
        : null;
    const extRaw =
      row.external_raw !== null && row.external_raw !== undefined && row.external_raw !== ''
        ? Number(row.external_raw)
        : null;

    const externalScaled =
      extRaw !== null && Number.isFinite(extRaw) ? round2(extRaw * EXAM_REGULATIONS.externalWeight) : null;
    const total =
      internalRaw !== null &&
      Number.isFinite(internalRaw) &&
      externalScaled !== null
        ? round2(Math.min(EXAM_REGULATIONS.totalMax, internalRaw + externalScaled))
        : null;

    return {
      ...row,
      internal: internalRaw !== null && Number.isFinite(internalRaw) ? round2(internalRaw) : null,
      external_raw: extRaw !== null && Number.isFinite(extRaw) ? round2(extRaw) : null,
      external_scaled: externalScaled,
      total,
    };
  });

  const validTotals = prelim.map((r) => r.total).filter((t) => t !== null && Number.isFinite(t));
  let cohortMean = null;
  let cohortSd = null;

  if (validTotals.length > 0) {
    const mean = validTotals.reduce((a, b) => a + b, 0) / validTotals.length;
    const variance =
      validTotals.reduce((acc, v) => acc + Math.pow(v - mean, 2), 0) / validTotals.length;
    cohortMean = round2(mean);
    cohortSd = round2(Math.sqrt(variance));
  }

  const computed = prelim.map((r) => {
    const grade = gradeFromCohortStats(r.total, r.external_raw, cohortMean, cohortSd);
    return {
      ...r,
      grade,
      passed: grade !== null && grade !== 'F',
    };
  });

  return {
    rows: computed,
    cohort_mean: cohortMean,
    cohort_sd: cohortSd,
  };
}

function unwrapOne(rel) {
  if (Array.isArray(rel)) return rel[0] || null;
  return rel || null;
}

class SrpsDataClient {
  constructor() {
    this.mode = 'local-server'; // 'supabase' | 'local-server'
    this.supabase = null;
    this.supabaseCredentialsPresent = false;
    this.memoryToken = null; // Held in JS memory only (never localStorage)
    this.persistenceMessage =
      'Supabase database is not connected yet. Using server-side data abstraction (changes are not saved to Supabase PostgreSQL).';
  }

  async init() {
    const creds = getSupabaseCredentials();
    this.supabaseCredentialsPresent = Boolean(creds.url && creds.key);

    if (this.supabaseCredentialsPresent) {
      try {
        const candidate = createClient(creds.url, creds.key, {
          auth: {
            persistSession: true,
            autoRefreshToken: true,
            detectSessionInUrl: false,
          },
        });

        // Probe whether the normalized schema + actual 9 courses (e.g. CSEL202)
        // have been applied to the connected Supabase database.
        const probe = await candidate
          .from('courses')
          .select('id, course_code, department, course_category')
          .eq('course_code', 'CSEL202')
          .maybeSingle();

        if (!probe.error && probe.data) {
          this.supabase = candidate;
          this.mode = 'supabase';
          this.persistenceMessage = 'Connected to Supabase PostgreSQL with normalized SRPS schema.';
          return this.getPersistenceStatus();
        }

        // Credentials exist, but the new schema / 9 actual courses are not applied in Supabase yet
        this.supabase = null;
        this.mode = 'local-server';
        this.persistenceMessage =
          'Supabase credentials detected, but the updated normalized schema & 9 actual courses (supabase-schema.sql) have not been applied to Supabase yet. Running on the local Express backend abstraction — changes are NOT saved to Supabase PostgreSQL.';
        return this.getPersistenceStatus();
      } catch (err) {
        console.warn('VVITU SRPS: Supabase probe failed, using local Express backend:', err);
      }
    }

    this.mode = 'local-server';
    this.supabase = null;
    try {
      const res = await fetch('/api/status');
      if (res.ok) {
        const info = await res.json();
        if (info?.message) {
          this.persistenceMessage = info.message;
        }
      }
    } catch {
      // Keep default honest persistence message
    }
    return this.getPersistenceStatus();
  }

  isSupabaseMode() {
    return this.mode === 'supabase' && Boolean(this.supabase);
  }

  getPersistenceStatus() {
    return {
      connected: this.isSupabaseMode(),
      credentialsDetected: this.supabaseCredentialsPresent,
      mode: this.mode,
      label: this.isSupabaseMode()
        ? 'Supabase Connected'
        : this.supabaseCredentialsPresent
          ? 'Supabase Migration Pending (Local Backend)'
          : 'Not Connected to Supabase',
      message: this.persistenceMessage,
    };
  }

  async apiFetch(url, options = {}) {
    const headers = {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    };
    if (this.memoryToken) {
      headers.Authorization = `Bearer ${this.memoryToken}`;
    }

    const res = await fetch(url, {
      ...options,
      headers,
    });

    const contentType = res.headers.get('content-type') || '';
    const data = contentType.includes('application/json') ? await res.json() : null;

    if (!res.ok) {
      const err = new Error(data?.error || `Request failed (${res.status})`);
      err.status = res.status;
      throw err;
    }

    return data;
  }

  // ==========================================================================
  // AUTHENTICATION
  // ==========================================================================
  async restoreSession() {
    if (this.isSupabaseMode()) {
      const { data, error } = await this.supabase.auth.getSession();
      if (error || !data?.session?.user) {
        return null;
      }
      return await this.hydrateSupabaseProfile(data.session.user, data.session);
    }

    if (!this.memoryToken) return null;
    try {
      const data = await this.apiFetch('/api/auth/me');
      return {
        session: { token: this.memoryToken },
        user: data.user,
        facultyProfile: data.facultyProfile || null,
        studentProfile: data.studentProfile || null,
      };
    } catch {
      this.memoryToken = null;
      return null;
    }
  }

  async signIn(email, password) {
    if (this.isSupabaseMode()) {
      const { data, error } = await this.supabase.auth.signInWithPassword({ email, password });
      if (error) throw error;
      if (!data?.user) throw new Error('Authentication succeeded without a user session.');
      return await this.hydrateSupabaseProfile(data.user, data.session);
    }

    const data = await this.apiFetch('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    this.memoryToken = data.token;
    return {
      session: { token: data.token },
      user: data.user,
      facultyProfile: data.facultyProfile || null,
      studentProfile: data.studentProfile || null,
    };
  }

  async signOut() {
    if (this.isSupabaseMode()) {
      await this.supabase.auth.signOut().catch(() => {});
      return;
    }
    if (this.memoryToken) {
      await this.apiFetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
      this.memoryToken = null;
    }
  }

  async hydrateSupabaseProfile(authUser, session) {
    const authUserId = authUser?.id;
    const authEmail = (authUser?.email || '').trim();
    const metaRole = authUser?.user_metadata?.role || '';
    const metaName = authUser?.user_metadata?.full_name || '';

    let userRow = null;
    const byId = await this.supabase
      .from('users')
      .select('id, full_name, email, role, is_active')
      .eq('id', authUserId)
      .maybeSingle();

    if (byId.data) {
      userRow = byId.data;
    } else if (authEmail) {
      const byEmail = await this.supabase
        .from('users')
        .select('id, full_name, email, role, is_active')
        .ilike('email', authEmail)
        .maybeSingle();
      if (byEmail.data) userRow = byEmail.data;
    }

    let studentProfile = null;
    if (!userRow || String(userRow.role || '').toLowerCase() === 'student') {
      const targetId = userRow?.id || authUserId;
      const stu = await this.supabase
        .from('students')
        .select('id, user_id, reg_no, programme, semester, batch_year')
        .eq('user_id', targetId)
        .maybeSingle();
      if (stu.data) studentProfile = stu.data;
    }

    if (!userRow) {
      if (studentProfile || metaRole) {
        userRow = {
          id: authUserId,
          full_name: metaName || authEmail.split('@')[0] || 'User',
          email: authEmail,
          role: String(metaRole || 'student').toLowerCase().trim(),
          is_active: true,
        };
      } else {
        throw new Error('User profile record not found in public.users (or blocked by RLS policy).');
      }
    }

    if (userRow.is_active === false) {
      await this.supabase.auth.signOut().catch(() => {});
      throw new Error('This account has been deactivated. Contact the Examination Cell.');
    }

    userRow.role = String(userRow.role || '').toLowerCase().trim();

    let facultyProfile = null;
    if (userRow.role === 'faculty' || userRow.role === 'hod') {
      const facRes = await this.supabase
        .from('faculty')
        .select('id, user_id, emp_no, full_name, is_name_unconfirmed, department')
        .eq('user_id', userRow.id)
        .maybeSingle();
      facultyProfile = facRes.data || null;
    }

    return {
      session,
      user: userRow,
      facultyProfile,
      studentProfile,
    };
  }

  // ==========================================================================
  // COURSES & ADMIN ASSIGNMENT MANAGEMENT
  // ==========================================================================
  normalizeSupabaseCourse(course, regCount = null, marksCount = null) {
    const fac = unwrapOne(course.faculty);
    const facUser = unwrapOne(fac?.users);
    const facultyName = fac?.full_name || facUser?.full_name || null;
    const resolvedRegCount =
      regCount !== null && regCount !== undefined
        ? Number(regCount)
        : Number(course.registered_student_count || 0);
    const resolvedMarksCount =
      marksCount !== null && marksCount !== undefined
        ? Number(marksCount)
        : Number(course.marks_entry_count || 0);

    return {
      id: course.id,
      course_code: course.course_code,
      title: course.title,
      faculty_id: course.faculty_id || null,
      department: course.department ?? fac?.department ?? null,
      semester: course.semester ?? null,
      credits: course.credits ?? null,
      course_category: course.course_category ?? null,
      status: course.status || 'draft',
      remarks: course.remarks || null,
      submitted_at: course.submitted_at || null,
      approved_at: course.approved_at || null,
      processed_at: course.processed_at || null,
      published_at: course.published_at || null,
      cohort_mean: course.cohort_mean ?? null,
      cohort_sd: course.cohort_sd ?? null,
      faculty: fac
        ? {
            id: fac.id,
            emp_no: fac.emp_no,
            full_name: facultyName,
            is_name_unconfirmed: Boolean(fac.is_name_unconfirmed),
            department: fac.department ?? null,
          }
        : null,
      faculty_name: facultyName,
      is_faculty_unconfirmed: Boolean(fac?.is_name_unconfirmed),
      registered_student_count: resolvedRegCount,
      marks_entry_count: resolvedMarksCount,
      has_actual_marks_data:
        resolvedMarksCount > 0 ||
        Boolean(course.submitted_at) ||
        ['submitted', 'approved', 'processed', 'published'].includes(course.status),
    };
  }

  async getCourses(currentUser, facultyProfile) {
    if (!this.isSupabaseMode()) {
      const data = await this.apiFetch('/api/courses');
      return data.courses || [];
    }

    let query = this.supabase
      .from('courses')
      .select(
        `
        id, course_code, title, department, semester, credits, course_category,
        faculty_id, status, remarks, cohort_mean, cohort_sd,
        submitted_at, approved_at, processed_at, published_at,
        faculty (
          id, emp_no, full_name, is_name_unconfirmed, department,
          users ( full_name )
        )
      `
      )
      .order('course_code', { ascending: true });

    if (currentUser?.role === 'faculty' && facultyProfile?.id) {
      query = query.eq('faculty_id', facultyProfile.id);
    }

    const { data, error } = await query;
    if (error) throw error;
    const rows = data || [];
    if (!rows.length) return [];

    const courseIds = rows.map((c) => c.id);
    const [regsRes, allInternalMarks] = await Promise.all([
      this.supabase
        .from('student_course_registrations')
        .select('course_id')
        .eq('status', 'registered')
        .in('course_id', courseIds)
        .range(0, 999),
      (async () => {
        const collected = [];
        let from = 0;
        const pageSize = 1000;
        while (true) {
          const { data: page, error: pErr } = await this.supabase
            .from('marks')
            .select('course_id, student_id')
            .in('course_id', courseIds)
            .neq('academic_examination_or_semester', EXTERNAL_MARK_TAG)
            .range(from, from + pageSize - 1);
          if (pErr || !page || !page.length) break;
          collected.push(...page);
          if (page.length < pageSize) break;
          from += pageSize;
        }
        return collected;
      })(),
    ]);

    const regCountMap = new Map();
    if (!regsRes.error && Array.isArray(regsRes.data)) {
      regsRes.data.forEach((r) => {
        regCountMap.set(r.course_id, (regCountMap.get(r.course_id) || 0) + 1);
      });
    }

    const marksStudentsMap = new Map();
    allInternalMarks.forEach((m) => {
      if (!marksStudentsMap.has(m.course_id)) {
        marksStudentsMap.set(m.course_id, new Set());
      }
      marksStudentsMap.get(m.course_id).add(m.student_id);
    });

    return rows.map((c) =>
      this.normalizeSupabaseCourse(
        c,
        regCountMap.get(c.id) || 0,
        marksStudentsMap.get(c.id)?.size || 0
      )
    );
  }

  async assignFacultyToCourse(courseId, facultyId, remarks = '') {
    if (!this.isSupabaseMode()) {
      return await this.apiFetch(`/api/courses/${encodeURIComponent(courseId)}/assign-faculty`, {
        method: 'PATCH',
        body: JSON.stringify({ faculty_id: facultyId || null, remarks }),
      });
    }

    const rpcRes = await this.supabase.rpc('assign_faculty_to_course', {
      p_course_id: courseId,
      p_faculty_id: facultyId || null,
      p_remarks: remarks || null,
    });
    if (rpcRes.error) {
      throw rpcRes.error;
    }
    return { success: true };
  }

  async getCourseAssignmentHistory(courseId) {
    if (!this.isSupabaseMode()) {
      const data = await this.apiFetch(
        `/api/courses/${encodeURIComponent(courseId)}/assignment-history`
      );
      return data.history || [];
    }

    const { data, error } = await this.supabase
      .from('faculty_course_assignments')
      .select('id, course_id, previous_faculty_id, faculty_id, assigned_by, assigned_at, status, remarks')
      .eq('course_id', courseId)
      .order('assigned_at', { ascending: false });

    if (error) return [];
    return data || [];
  }

  // ==========================================================================
  // COURSE-SPECIFIC MARKS ENTRY, EXTERNAL PROCESSING & REVIEW
  // ==========================================================================
  async getCourseMarksWorkspace(courseId) {
    if (!this.isSupabaseMode()) {
      return await this.apiFetch(`/api/courses/${encodeURIComponent(courseId)}/marks`);
    }

    const { data: courseData, error: cErr } = await this.supabase
      .from('courses')
      .select(
        `
        id, course_code, title, department, semester, credits, course_category,
        faculty_id, status, remarks, cohort_mean, cohort_sd,
        submitted_at, approved_at, processed_at, published_at,
        faculty ( id, emp_no, full_name, is_name_unconfirmed, department, users(full_name) )
      `
      )
      .eq('id', courseId)
      .maybeSingle();

    if (cErr) throw cErr;
    if (!courseData) throw new Error('Access denied or course not found.');

    const regQuery = await this.supabase
      .from('student_course_registrations')
      .select(
        `
        id, student_id, course_id, academic_term, status,
        students ( id, reg_no, programme, semester, batch_year, users(full_name, email) )
      `
      )
      .eq('course_id', courseId)
      .eq('status', 'registered')
      .range(0, 999);

    if (regQuery.error) throw regQuery.error;
    const regsData = regQuery.data || [];

    const { data: marksData } = await this.supabase
      .from('marks')
      .select(
        'id, registration_id, student_id, course_id, faculty_id, assessment_component_id, academic_examination_or_semester, marks_obtained, submission_status, updated_at'
      )
      .eq('course_id', courseId)
      .order('updated_at', { ascending: false })
      .range(0, 4999);

    const internalByStudent = new Map();
    const externalByStudent = new Map();
    (marksData || []).forEach((m) => {
      if (m.academic_examination_or_semester === EXTERNAL_MARK_TAG) {
        if (!externalByStudent.has(m.student_id)) {
          externalByStudent.set(m.student_id, m);
        }
      } else {
        if (!internalByStudent.has(m.student_id)) {
          internalByStudent.set(m.student_id, m);
        }
      }
    });

    const rawRegistrations = regsData
      .map((r) => {
        const stu = unwrapOne(r.students) || {};
        const stuUser = unwrapOne(stu.users) || {};
        const internalMark = internalByStudent.get(r.student_id) || null;
        const externalMark = externalByStudent.get(r.student_id) || null;
        return {
          registration_id: r.id,
          student_id: r.student_id,
          reg_no: stu.reg_no || 'Not provided',
          full_name: stuUser.full_name || 'Not provided',
          academic_term: r.academic_term || null,
          mark: internalMark,
          external_mark: externalMark,
          internal:
            internalMark && internalMark.marks_obtained !== null
              ? Number(internalMark.marks_obtained)
              : null,
          external_raw:
            externalMark && externalMark.marks_obtained !== null
              ? Number(externalMark.marks_obtained)
              : null,
        };
      })
      .sort((a, b) => String(a.reg_no).localeCompare(String(b.reg_no)));

    const computed = computeCohortResults(rawRegistrations);
    const normalizedCourse = this.normalizeSupabaseCourse(
      courseData,
      rawRegistrations.length,
      internalByStudent.size
    );
    if (normalizedCourse.cohort_mean === null && computed.cohort_mean !== null) {
      normalizedCourse.cohort_mean = computed.cohort_mean;
    }
    if (normalizedCourse.cohort_sd === null && computed.cohort_sd !== null) {
      normalizedCourse.cohort_sd = computed.cohort_sd;
    }

    return {
      course: normalizedCourse,
      assessment_components: [],
      regulations_configured: true,
      regulations: EXAM_REGULATIONS,
      cohort_mean: computed.cohort_mean,
      cohort_sd: computed.cohort_sd,
      registrations: computed.rows,
      submissions: [],
    };
  }

  async saveCourseMarksDraft(courseId, payload) {
    if (!this.isSupabaseMode()) {
      return await this.apiFetch(`/api/courses/${encodeURIComponent(courseId)}/marks/draft`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
    }

    const { entries, faculty_id, academic_examination_or_semester } = payload;
    await Promise.all(
      entries.map(async (entry) => {
        const record = {
          registration_id: entry.registration_id,
          student_id: entry.student_id,
          course_id: courseId,
          faculty_id,
          academic_examination_or_semester: academic_examination_or_semester || 'Semester 3',
          marks_obtained: entry.marks_obtained,
          submission_status: 'draft',
          updated_at: new Date().toISOString(),
        };
        const { error } = await this.supabase.from('marks').upsert(record);
        if (error) throw error;
      })
    );
    return { success: true };
  }

  async submitCourseMarks(courseId) {
    if (!this.isSupabaseMode()) {
      return await this.apiFetch(`/api/courses/${encodeURIComponent(courseId)}/marks/submit`, {
        method: 'POST',
      });
    }

    const now = new Date().toISOString();
    const { error } = await this.supabase
      .from('courses')
      .update({ status: 'submitted', submitted_at: now })
      .eq('id', courseId);
    if (error) throw error;
    return { success: true };
  }

  async reviewCourseMarks(courseId, decision, remarks = '') {
    if (!this.isSupabaseMode()) {
      return await this.apiFetch(`/api/courses/${encodeURIComponent(courseId)}/review`, {
        method: 'POST',
        body: JSON.stringify({ decision, remarks }),
      });
    }

    const update =
      decision === 'approve'
        ? { status: 'approved', approved_at: new Date().toISOString(), remarks: null }
        : { status: 'returned', remarks };
    const { error } = await this.supabase.from('courses').update(update).eq('id', courseId);
    if (error) throw error;
    return { success: true };
  }

  async saveExternalMarks(courseId, payload) {
    if (!this.isSupabaseMode()) {
      return await this.apiFetch(`/api/courses/${encodeURIComponent(courseId)}/external-marks`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
    }

    const { entries, faculty_id, cohort_mean, cohort_sd } = payload;
    const now = new Date().toISOString();

    const { data: existingRows, error: fetchErr } = await this.supabase
      .from('marks')
      .select('id, student_id')
      .eq('course_id', courseId)
      .eq('academic_examination_or_semester', EXTERNAL_MARK_TAG)
      .range(0, 4999);
    if (fetchErr) throw fetchErr;

    const existingByStudent = new Map((existingRows || []).map((r) => [r.student_id, r.id]));
    const toInsert = [];
    const toUpdate = [];

    for (const entry of entries || []) {
      const existingId = existingByStudent.get(entry.student_id);
      if (existingId) {
        toUpdate.push({
          id: existingId,
          marks_obtained: entry.external_raw,
          updated_at: now,
        });
      } else if (entry.external_raw !== null && entry.external_raw !== undefined) {
        toInsert.push({
          registration_id: entry.registration_id,
          student_id: entry.student_id,
          course_id: courseId,
          faculty_id: faculty_id || null,
          assessment_component_id: null,
          academic_examination_or_semester: EXTERNAL_MARK_TAG,
          marks_obtained: entry.external_raw,
          submission_status: 'approved',
          updated_at: now,
        });
      }
    }

    if (toInsert.length > 0) {
      const { error: insErr } = await this.supabase.from('marks').insert(toInsert);
      if (insErr) throw insErr;
    }

    // Batch updates in chunks of 20 for snappy responsiveness
    for (let i = 0; i < toUpdate.length; i += 20) {
      const chunk = toUpdate.slice(i, i + 20);
      await Promise.all(
        chunk.map(async (item) => {
          const { error: upErr } = await this.supabase
            .from('marks')
            .update({ marks_obtained: item.marks_obtained, updated_at: item.updated_at })
            .eq('id', item.id);
          if (upErr) throw upErr;
        })
      );
    }

    if (cohort_mean !== undefined || cohort_sd !== undefined) {
      await this.supabase
        .from('courses')
        .update({
          cohort_mean: cohort_mean ?? null,
          cohort_sd: cohort_sd ?? null,
        })
        .eq('id', courseId);
    }

    return { success: true, saved_count: (entries || []).length };
  }

  async calculateCourseResults(courseId, payload) {
    if (!this.isSupabaseMode()) {
      return await this.apiFetch(`/api/courses/${encodeURIComponent(courseId)}/calculate`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    }

    await this.saveExternalMarks(courseId, payload);
    const now = new Date().toISOString();
    const { error } = await this.supabase
      .from('courses')
      .update({
        cohort_mean: payload.cohort_mean ?? null,
        cohort_sd: payload.cohort_sd ?? null,
        status: 'processed',
        processed_at: now,
      })
      .eq('id', courseId);
    if (error) throw error;
    return {
      success: true,
      cohort_mean: payload.cohort_mean ?? null,
      cohort_sd: payload.cohort_sd ?? null,
    };
  }

  async publishCourseResults(courseId, payload) {
    if (!this.isSupabaseMode()) {
      return await this.apiFetch(`/api/courses/${encodeURIComponent(courseId)}/publish`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    }

    if (payload?.entries?.length) {
      await this.saveExternalMarks(courseId, payload);
    }
    const now = new Date().toISOString();
    const { error: cErr } = await this.supabase
      .from('courses')
      .update({
        cohort_mean: payload?.cohort_mean ?? null,
        cohort_sd: payload?.cohort_sd ?? null,
        status: 'published',
        processed_at: payload?.processed_at || now,
        published_at: now,
      })
      .eq('id', courseId);
    if (cErr) throw cErr;

    await this.supabase
      .from('marks')
      .update({ submission_status: 'published', updated_at: now })
      .eq('course_id', courseId);

    return { success: true };
  }

  // ==========================================================================
  // MASTER DIRECTORIES & AUDIT LOGS
  // ==========================================================================
  async getFacultyList() {
    if (!this.isSupabaseMode()) {
      const data = await this.apiFetch('/api/faculty');
      return data.faculty || [];
    }

    const { data, error } = await this.supabase
      .from('faculty')
      .select('id, user_id, emp_no, full_name, is_name_unconfirmed, department, users(full_name, email)')
      .order('emp_no', { ascending: true });
    if (error) throw error;

    return (data || []).map((f) => {
      const u = unwrapOne(f.users) || {};
      return {
        id: f.id,
        user_id: f.user_id,
        emp_no: f.emp_no,
        full_name: f.full_name || u.full_name || 'Not provided',
        is_name_unconfirmed: Boolean(f.is_name_unconfirmed),
        department: f.department || null,
        email: u.email || null,
      };
    });
  }

  async getStudentsList() {
    if (!this.isSupabaseMode()) {
      const data = await this.apiFetch('/api/students');
      return data.students || [];
    }

    const { data, error } = await this.supabase
      .from('students')
      .select('id, user_id, reg_no, programme, semester, batch_year, users(full_name, email)')
      .order('reg_no', { ascending: true });
    if (error) throw error;

    return (data || []).map((s) => {
      const u = unwrapOne(s.users) || {};
      return {
        id: s.id,
        reg_no: s.reg_no,
        full_name: u.full_name || 'Not provided',
        email: u.email || null,
        programme: s.programme || null,
        semester: s.semester ?? null,
        batch_year: s.batch_year ?? null,
      };
    });
  }

  async getAuditLogs() {
    if (!this.isSupabaseMode()) {
      const data = await this.apiFetch('/api/audit-logs');
      return data.logs || [];
    }

    const [logsRes, usersRes] = await Promise.all([
      this.supabase
        .from('audit_logs')
        .select('id, actor_id, action, entity, entity_id, details, created_at')
        .order('created_at', { ascending: false })
        .limit(150),
      this.supabase.from('users').select('id, full_name, email, role'),
    ]);
    if (logsRes.error) throw logsRes.error;
    const usersMap = new Map((usersRes.data || []).map((u) => [u.id, u]));

    return (logsRes.data || []).map((log) => {
      const actor = usersMap.get(log.actor_id);
      return {
        ...log,
        actor_name: actor ? actor.full_name : log.actor_id || 'System',
        actor_role: actor ? actor.role : 'system',
        actor_email: actor ? actor.email : null,
      };
    });
  }

  async getStudentPublishedResults(studentProfile = null) {
    if (!this.isSupabaseMode()) {
      const data = await this.apiFetch('/api/student/results').catch(() => ({ results: [] }));
      return data.results || [];
    }

    const { data: publishedCourses, error: cErr } = await this.supabase
      .from('courses')
      .select('id, course_code, title, credits, status, cohort_mean, cohort_sd')
      .eq('status', 'published')
      .order('course_code', { ascending: true });

    if (cErr) throw cErr;
    if (!publishedCourses || !publishedCourses.length) {
      return [];
    }

    let studentId = studentProfile?.id || null;
    if (!studentId) {
      const { data: sessionData } = await this.supabase.auth.getSession();
      const uid = sessionData?.session?.user?.id;
      if (uid) {
        const { data: stu } = await this.supabase
          .from('students')
          .select('id')
          .eq('user_id', uid)
          .maybeSingle();
        studentId = stu?.id || null;
      }
    }

    if (!studentId) return [];

    const courseIds = publishedCourses.map((c) => c.id);
    const { data: marksData, error: mErr } = await this.supabase
      .from('marks')
      .select('course_id, student_id, academic_examination_or_semester, marks_obtained, updated_at')
      .eq('student_id', studentId)
      .in('course_id', courseIds)
      .order('updated_at', { ascending: false })
      .range(0, 999);

    if (mErr) throw mErr;

    const internalByCourse = new Map();
    const externalByCourse = new Map();
    (marksData || []).forEach((m) => {
      if (m.academic_examination_or_semester === EXTERNAL_MARK_TAG) {
        if (!externalByCourse.has(m.course_id) && m.marks_obtained !== null) {
          externalByCourse.set(m.course_id, Number(m.marks_obtained));
        }
      } else {
        if (!internalByCourse.has(m.course_id) && m.marks_obtained !== null) {
          internalByCourse.set(m.course_id, Number(m.marks_obtained));
        }
      }
    });

    return publishedCourses.map((c) => {
      const internal = internalByCourse.has(c.id) ? round2(internalByCourse.get(c.id)) : null;
      const externalRaw = externalByCourse.has(c.id) ? round2(externalByCourse.get(c.id)) : null;
      const externalScaled =
        externalRaw !== null ? round2(externalRaw * EXAM_REGULATIONS.externalWeight) : null;
      const total =
        internal !== null && externalScaled !== null
          ? round2(Math.min(EXAM_REGULATIONS.totalMax, internal + externalScaled))
          : null;
      const grade = gradeFromCohortStats(total, externalRaw, c.cohort_mean, c.cohort_sd) || '--';
      return {
        course_id: c.id,
        course_code: c.course_code,
        title: c.title,
        credits: c.credits ?? 0,
        mid_total: internal !== null ? round2(internal * 0.5) : null,
        ca_total: internal !== null ? round2(internal * 0.5) : null,
        internal_total: internal,
        external_raw: externalRaw,
        external_total: externalScaled,
        total,
        grade,
        status: 'published',
      };
    });
  }

  // ==========================================================================
  // ADMIN BULK STUDENT IMPORT, SUPABASE STUDENT SYNC & COURSE ASSIGNMENT
  // ==========================================================================
  async importStudents(students, assignToAllCourses = true, source = 'csv_import') {
    if (!this.isSupabaseMode()) {
      return await this.apiFetch('/api/admin/students/import', {
        method: 'POST',
        body: JSON.stringify({ students, assignToAllCourses, source }),
      });
    }

    // In live Supabase mode, invoke bulk assignment RPC across existing students
    if (assignToAllCourses) {
      return await this.assignAllStudentsToAllCourses();
    }
    return { success: true };
  }

  async assignAllStudentsToAllCourses() {
    if (!this.isSupabaseMode()) {
      return await this.apiFetch('/api/admin/courses/assign-all-students', {
        method: 'POST',
      });
    }

    const { data, error } = await this.supabase.rpc('assign_all_students_to_all_courses');
    if (error) throw error;
    return { success: true, ...(data || {}) };
  }

  async pullStudentsFromSupabase(supabaseEmail, supabasePassword, assignToAllCourses = true) {
    const creds = getSupabaseCredentials();
    if (!creds.url || !creds.key) {
      throw new Error('Supabase URL and Anon Key are not configured in environment secrets.');
    }

    const tempClient = createClient(creds.url, creds.key, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    });

    try {
      const signInRes = await tempClient.auth.signInWithPassword({
        email: supabaseEmail.trim(),
        password: supabasePassword,
      });
      if (signInRes.error) {
        throw new Error(`Supabase sign-in failed: ${signInRes.error.message}`);
      }

      // Fetch all students from public.students joined with public.users
      let studentRows = [];
      const joined = await tempClient
        .from('students')
        .select('id, user_id, reg_no, programme, semester, batch_year, users(full_name, email)')
        .order('reg_no', { ascending: true });

      if (!joined.error && Array.isArray(joined.data)) {
        studentRows = joined.data.map((s) => {
          const u = unwrapOne(s.users) || {};
          return {
            id: s.id,
            user_id: s.user_id || null,
            reg_no: s.reg_no,
            full_name: u.full_name || s.full_name || s.reg_no,
            email: u.email || s.email || null,
            programme: s.programme || null,
            semester: s.semester ?? null,
            batch_year: s.batch_year ?? null,
          };
        });
      } else {
        const plain = await tempClient
          .from('students')
          .select('*')
          .order('reg_no', { ascending: true });
        if (plain.error) {
          throw new Error(`Failed to read students from Supabase: ${plain.error.message}`);
        }
        studentRows = (plain.data || []).map((s) => ({
          id: s.id,
          user_id: s.user_id || null,
          reg_no: s.reg_no,
          full_name: s.full_name || s.name || s.reg_no,
          email: s.email || null,
          programme: s.programme || null,
          semester: s.semester ?? null,
          batch_year: s.batch_year ?? null,
        }));
      }

      if (studentRows.length === 0) {
        throw new Error(
          'Connected to Supabase, but 0 rows were returned from public.students. Make sure you signed in with a Supabase Admin account that has SELECT permission on public.students.'
        );
      }

      return await this.importStudents(studentRows, assignToAllCourses, 'supabase_sync');
    } finally {
      await tempClient.auth.signOut().catch(() => {});
    }
  }

  async updateFacultyProfile(facultyId, payload) {
    if (!this.isSupabaseMode()) {
      return await this.apiFetch(`/api/admin/faculty/${encodeURIComponent(facultyId)}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
    }

    const { error } = await this.supabase
      .from('faculty')
      .update({
        full_name: payload.full_name,
        is_name_unconfirmed: Boolean(payload.is_name_unconfirmed),
      })
      .eq('id', facultyId);
    if (error) throw error;
    return { success: true };
  }
}

export const srpsData = new SrpsDataClient();
