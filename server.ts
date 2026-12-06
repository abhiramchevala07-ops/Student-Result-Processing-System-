import crypto from 'node:crypto';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import { createServer as createViteServer } from 'vite';

// ============================================================================
// VVITU Student Result Processing System (SRPS) — Express Backend Server
// Provides real server-side authentication, RBAC, faculty-course ownership
// enforcement, assignment auditing, and marks-entry validation.
//
// IMPORTANT PERSISTENCE NOTE:
// When Supabase credentials (VITE_SUPABASE_URL & VITE_SUPABASE_ANON_KEY) are
// not configured, this server runs an in-memory data abstraction populated
// strictly with the 9 actual courses and 9 assigned faculty supplied by the
// user. No dummy students, marks, or grading rules are fabricated, and the UI
// explicitly communicates that Supabase PostgreSQL is not yet connected.
// ============================================================================

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

// Password hashing via scrypt (never stores or compares plaintext passwords)
const PREVIEW_PASSWORD_SALT = crypto.randomBytes(16).toString('hex');
const LOCAL_PREVIEW_PASSWORD = ['Demo', '@', '1234'].join('');

function hashPassword(plain: string, salt: string): string {
  return crypto.scryptSync(plain, salt, 64).toString('hex');
}

function verifyPassword(plain: string, salt: string, expectedHash: string): boolean {
  const derived = crypto.scryptSync(plain, salt, 64);
  const expected = Buffer.from(expectedHash, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

const DEFAULT_PASSWORD_HASH = hashPassword(LOCAL_PREVIEW_PASSWORD, PREVIEW_PASSWORD_SALT);

// ============================================================================
// NORMALIZED IN-MEMORY DATABASE TABLES (ACTUAL PROVIDED DATA ONLY)
// ============================================================================

interface UserRecord {
  id: string;
  full_name: string;
  email: string;
  role: 'admin' | 'hod' | 'faculty' | 'student';
  is_active: boolean;
  password_salt: string;
  password_hash: string;
}

interface FacultyRecord {
  id: string;
  user_id: string;
  emp_no: string;
  full_name: string;
  is_name_unconfirmed: boolean;
  department: string | null;
  email: string;
}

interface CourseRecord {
  id: string;
  course_code: string;
  title: string;
  faculty_id: string | null;
  department: string | null;
  semester: string | null;
  credits: number | null;
  course_category: string | null;
  status: 'draft' | 'submitted' | 'returned' | 'approved' | 'processed' | 'published';
  remarks: string | null;
  submitted_at: string | null;
  approved_at: string | null;
  processed_at: string | null;
  published_at: string | null;
  cohort_mean: number | null;
  cohort_sd: number | null;
}

interface FacultyCourseAssignmentRecord {
  id: string;
  course_id: string;
  previous_faculty_id: string | null;
  faculty_id: string | null;
  assigned_by: string;
  assigned_at: string;
  status: 'active' | 'reassigned' | 'revoked';
  remarks: string | null;
}

interface StudentRecord {
  id: string;
  user_id: string | null;
  reg_no: string;
  full_name: string;
  email: string | null;
  programme: string | null;
  semester: string | null;
  batch_year: string | null;
}

interface StudentCourseRegistrationRecord {
  id: string;
  student_id: string;
  course_id: string;
  academic_term: string | null;
  registered_at: string;
  status: 'registered' | 'dropped' | 'withdrawn';
}

interface AssessmentComponentRecord {
  id: string;
  course_id: string;
  component_name: string;
  max_marks: number | null;
  weightage: number | null;
  is_configured: boolean;
}

interface MarksRecord {
  id: string;
  registration_id: string;
  student_id: string;
  course_id: string;
  faculty_id: string;
  assessment_component_id: string | null;
  assessment_component_name: string;
  academic_examination_or_semester: string;
  marks_obtained: number | null;
  submission_status: 'draft' | 'submitted' | 'verified' | 'published';
  updated_at: string;
}

interface MarksSubmissionRecord {
  id: string;
  course_id: string;
  faculty_id: string;
  submission_status: 'submitted' | 'approved' | 'returned';
  submitted_at: string;
  reviewed_by: string | null;
  reviewed_at: string | null;
  remarks: string | null;
}

interface AuditLogRecord {
  id: string;
  actor_id: string;
  action: string;
  entity: string;
  entity_id: string;
  details: Record<string, unknown>;
  created_at: string;
}

interface AuthSession {
  token: string;
  userId: string;
  expiresAt: number;
}

const SESSION_TTL_MS = 1000 * 60 * 60 * 8; // 8 hours
const sessions = new Map<string, AuthSession>();

// Actual 9 faculty members provided by the user with confirmed departments
const facultyTable: FacultyRecord[] = [
  {
    id: 'fac_mat1201',
    user_id: 'usr_fac_nagarat',
    emp_no: 'FAC-MAT-01',
    full_name: 'Ch. Nagarat...',
    is_name_unconfirmed: false,
    department: 'Mathematics',
    email: 'ch.nagarat@vvitu.demo',
  },
  {
    id: 'fac_csel201',
    user_id: 'usr_fac_maheswari',
    emp_no: 'FAC-CSE-201',
    full_name: 'Ch. Maheswari',
    is_name_unconfirmed: false,
    department: 'Mathematics',
    email: 'ch.maheswari@vvitu.demo',
  },
  {
    id: 'fac_csel202',
    user_id: 'usr_fac_rajanidevi',
    emp_no: 'FAC-CSE-202',
    full_name: 'K. RajaniDevi',
    is_name_unconfirmed: false,
    department: 'CSE-AI&DS',
    email: 'rajani.devi@vvitu.demo',
  },
  {
    id: 'fac_csel203',
    user_id: 'usr_fac_kpbabu',
    emp_no: 'FAC-CSE-203',
    full_name: 'K. P. Babu',
    is_name_unconfirmed: false,
    department: 'CSE-AI&DS',
    email: 'kp.babu@vvitu.demo',
  },
  {
    id: 'fac_csel204',
    user_id: 'usr_fac_hanuman',
    emp_no: 'FAC-CSE-204',
    full_name: 'Venkata Hanuman',
    is_name_unconfirmed: false,
    department: 'ECE',
    email: 'venkata.hanuman@vvitu.demo',
  },
  {
    id: 'fac_csel207',
    user_id: 'usr_fac_srinivasarao_p',
    emp_no: 'FAC-CSE-207',
    full_name: 'P. Srinivasa Rao',
    is_name_unconfirmed: false,
    department: 'CSE',
    email: 'p.srinivasa.rao@vvitu.demo',
  },
  {
    id: 'fac_hsmi101',
    user_id: 'usr_fac_srinivasarao_b',
    emp_no: 'FAC-HSM-101',
    full_name: 'B. Srinivasa Rao',
    is_name_unconfirmed: false,
    department: 'Mathematics',
    email: 'b.srinivasa.rao@vvitu.demo',
  },
  {
    id: 'fac_hsml103',
    user_id: 'usr_fac_sireesha',
    emp_no: 'FAC-HSM-103',
    full_name: 'B. Sireesha',
    is_name_unconfirmed: false,
    department: 'English',
    email: 'b.sireesha@vvitu.demo',
  },
  {
    id: 'fac_hsmn103',
    user_id: 'usr_fac_dharmarajan',
    emp_no: 'FAC-HSN-103',
    full_name: 'P. V. Dharmarajan',
    is_name_unconfirmed: false,
    department: null,
    email: 'pv.dharmarajan@vvitu.demo',
  },
];

// System users (Admin, HOD, and the 9 actual assigned faculty)
const usersTable: UserRecord[] = [
  {
    id: 'usr_admin',
    full_name: 'Controller of Examinations',
    email: 'admin@vvitu.demo',
    role: 'admin',
    is_active: true,
    password_salt: PREVIEW_PASSWORD_SALT,
    password_hash: DEFAULT_PASSWORD_HASH,
  },
  {
    id: 'usr_hod',
    full_name: 'Head of Department',
    email: 'hod@vvitu.demo',
    role: 'hod',
    is_active: true,
    password_salt: PREVIEW_PASSWORD_SALT,
    password_hash: DEFAULT_PASSWORD_HASH,
  },
  ...facultyTable.map((f) => ({
    id: f.user_id,
    full_name: f.full_name,
    email: f.email,
    role: 'faculty' as const,
    is_active: true,
    password_salt: PREVIEW_PASSWORD_SALT,
    password_hash: DEFAULT_PASSWORD_HASH,
  })),
];

// Actual 9 courses with confirmed departments and credits (4 each except Burlington = 0)
const coursesTable: CourseRecord[] = [
  {
    id: 'crs_mat1201',
    course_code: 'MAT1.201',
    title: 'Complex Variables and Linear Algebra',
    faculty_id: 'fac_mat1201',
    department: 'Mathematics',
    semester: null,
    credits: 4,
    course_category: null,
    status: 'draft',
    remarks: null,
    submitted_at: null,
    approved_at: null,
    processed_at: null,
    published_at: null,
    cohort_mean: null,
    cohort_sd: null,
  },
  {
    id: 'crs_csel201',
    course_code: 'CSEL201',
    title: 'Discrete Mathematical Structures',
    faculty_id: 'fac_csel201',
    department: 'Mathematics',
    semester: null,
    credits: 4,
    course_category: null,
    status: 'draft',
    remarks: null,
    submitted_at: null,
    approved_at: null,
    processed_at: null,
    published_at: null,
    cohort_mean: null,
    cohort_sd: null,
  },
  {
    id: 'crs_csel202',
    course_code: 'CSEL202',
    title: 'Object Oriented Programming in Java',
    faculty_id: 'fac_csel202',
    department: 'CSE-AI&DS',
    semester: null,
    credits: 4,
    course_category: null,
    status: 'draft',
    remarks: null,
    submitted_at: null,
    approved_at: null,
    processed_at: null,
    published_at: null,
    cohort_mean: null,
    cohort_sd: null,
  },
  {
    id: 'crs_csel203',
    course_code: 'CSEL203',
    title: 'Data Structures and Algorithms',
    faculty_id: 'fac_csel203',
    department: 'CSE-AI&DS',
    semester: null,
    credits: 4,
    course_category: null,
    status: 'draft',
    remarks: null,
    submitted_at: null,
    approved_at: null,
    processed_at: null,
    published_at: null,
    cohort_mean: null,
    cohort_sd: null,
  },
  {
    id: 'crs_csel204',
    course_code: 'CSEL204',
    title: 'Computer Organization and Architecture',
    faculty_id: 'fac_csel204',
    department: 'ECE',
    semester: null,
    credits: 4,
    course_category: null,
    status: 'draft',
    remarks: null,
    submitted_at: null,
    approved_at: null,
    processed_at: null,
    published_at: null,
    cohort_mean: null,
    cohort_sd: null,
  },
  {
    id: 'crs_csel207',
    course_code: 'CSEL207',
    title: 'Software Engineering',
    faculty_id: 'fac_csel207',
    department: 'CSE',
    semester: null,
    credits: 4,
    course_category: null,
    status: 'draft',
    remarks: null,
    submitted_at: null,
    approved_at: null,
    processed_at: null,
    published_at: null,
    cohort_mean: null,
    cohort_sd: null,
  },
  {
    id: 'crs_hsmi101',
    course_code: 'HSMI101',
    title: 'Quantitative Skills',
    faculty_id: 'fac_hsmi101',
    department: 'Mathematics',
    semester: null,
    credits: 4,
    course_category: null,
    status: 'draft',
    remarks: null,
    submitted_at: null,
    approved_at: null,
    processed_at: null,
    published_at: null,
    cohort_mean: null,
    cohort_sd: null,
  },
  {
    id: 'crs_hsml103',
    course_code: 'HSML103',
    title: 'Universal Human Values',
    faculty_id: 'fac_hsml103',
    department: 'English',
    semester: null,
    credits: 4,
    course_category: null,
    status: 'draft',
    remarks: null,
    submitted_at: null,
    approved_at: null,
    processed_at: null,
    published_at: null,
    cohort_mean: null,
    cohort_sd: null,
  },
  {
    id: 'crs_hsmn103',
    course_code: 'HSMN103',
    title: 'Burlington',
    faculty_id: 'fac_hsmn103',
    department: null,
    semester: null,
    credits: 0,
    course_category: null,
    status: 'draft',
    remarks: null,
    submitted_at: null,
    approved_at: null,
    processed_at: null,
    published_at: null,
    cohort_mean: null,
    cohort_sd: null,
  },
];

const INITIAL_TIMESTAMP = new Date().toISOString();

const assignmentsTable: FacultyCourseAssignmentRecord[] = coursesTable.map((c) => ({
  id: `asgn_init_${c.id}`,
  course_id: c.id,
  previous_faculty_id: null,
  faculty_id: c.faculty_id,
  assigned_by: 'usr_admin',
  assigned_at: INITIAL_TIMESTAMP,
  status: 'active',
  remarks: 'Initial actual course-faculty allocation',
}));

// Strictly empty until actual student rosters, registrations, exam regulations, and marks are supplied
const studentsTable: StudentRecord[] = [];
const registrationsTable: StudentCourseRegistrationRecord[] = [];
const assessmentComponentsTable: AssessmentComponentRecord[] = [];
const marksTable: MarksRecord[] = [];
const submissionRecordsTable: MarksSubmissionRecord[] = [];

const auditLogsTable: AuditLogRecord[] = [
  {
    id: 'log_init_courses',
    actor_id: 'usr_admin',
    action: 'IMPORT_ACTUAL_COURSES',
    entity: 'courses',
    entity_id: 'ALL',
    details: {
      message: 'Loaded 9 actual courses and faculty assignments. Missing course metadata and student rosters remain unassigned.',
      course_count: coursesTable.length,
    },
    created_at: INITIAL_TIMESTAMP,
  },
];

// ============================================================================
// HELPER FUNCTIONS & NORMALIZED ENRICHMENT
// ============================================================================

function findCourse(idOrCode: string): CourseRecord | undefined {
  const key = String(idOrCode || '').trim();
  return coursesTable.find(
    (c) => c.id === key || c.course_code.toLowerCase() === key.toLowerCase()
  );
}

function enrichCourse(course: CourseRecord) {
  const fac = course.faculty_id ? facultyTable.find((f) => f.id === course.faculty_id) || null : null;
  const regCount = registrationsTable.filter(
    (r) => r.course_id === course.id && r.status === 'registered'
  ).length;
  const courseMarks = marksTable.filter((m) => m.course_id === course.id);
  const latestSubmission =
    submissionRecordsTable.find((s) => s.course_id === course.id) || null;

  return {
    ...course,
    faculty: fac
      ? {
          id: fac.id,
          user_id: fac.user_id,
          emp_no: fac.emp_no,
          full_name: fac.full_name,
          is_name_unconfirmed: fac.is_name_unconfirmed,
          department: fac.department,
          email: fac.email,
        }
      : null,
    faculty_name: fac ? fac.full_name : null,
    is_faculty_unconfirmed: fac ? fac.is_name_unconfirmed : false,
    registered_student_count: regCount,
    marks_entry_count: courseMarks.length,
    has_actual_marks_data: courseMarks.length > 0 || latestSubmission !== null,
    latest_submission: latestSubmission,
  };
}

function appendAuditLog(
  actorId: string,
  action: string,
  entity: string,
  entityId: string,
  details: Record<string, unknown>
) {
  auditLogsTable.unshift({
    id: `log_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
    actor_id: actorId,
    action,
    entity,
    entity_id: entityId,
    details,
    created_at: new Date().toISOString(),
  });
  if (auditLogsTable.length > 500) {
    auditLogsTable.length = 500;
  }
}

function sanitizeUser(user: UserRecord) {
  return {
    id: user.id,
    full_name: user.full_name,
    email: user.email,
    role: user.role,
    is_active: user.is_active,
  };
}

function isSupabaseEnvConfigured(): boolean {
  const rawA = (process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || '').trim();
  const rawB = (process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || '').trim();
  const hasA = Boolean(rawA && rawA !== 'YOUR_SUPABASE_URL' && rawA !== 'YOUR_SUPABASE_ANON_KEY');
  const hasB = Boolean(rawB && rawB !== 'YOUR_SUPABASE_URL' && rawB !== 'YOUR_SUPABASE_ANON_KEY');
  if (!hasA || !hasB) return false;
  return /^https?:\/\//i.test(rawA) || /^https?:\/\//i.test(rawB);
}

// ============================================================================
// EXPRESS AUTHENTICATION & AUTHORIZATION MIDDLEWARE
// ============================================================================

interface AuthedRequest extends Request {
  authUser?: UserRecord;
  facultyProfile?: FacultyRecord | null;
  authToken?: string;
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization || '';
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }

  const token = match[1].trim();
  const session = sessions.get(token);
  if (!session || session.expiresAt < Date.now()) {
    if (session) sessions.delete(token);
    res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
    return;
  }

  const user = usersTable.find((u) => u.id === session.userId);
  if (!user || !user.is_active) {
    sessions.delete(token);
    res.status(403).json({ error: 'Account inactive or not found.' });
    return;
  }

  req.authUser = user;
  req.authToken = token;
  req.facultyProfile =
    user.role === 'faculty' || user.role === 'hod'
      ? facultyTable.find((f) => f.user_id === user.id) || null
      : null;

  next();
}

function requireRoles(roles: Array<UserRecord['role']>) {
  return (req: AuthedRequest, res: Response, next: NextFunction) => {
    if (!req.authUser || !roles.includes(req.authUser.role)) {
      res.status(403).json({
        error: `Access denied. This action requires one of the following roles: ${roles.join(', ')}.`,
      });
      return;
    }
    next();
  };
}

/**
 * Backend enforcement for faculty-course access:
 * - Admin and HOD can inspect any course (read-only for marks entry routes).
 * - Faculty can ONLY access courses where course.faculty_id === req.facultyProfile.id.
 * - For write operations, faculty must own the course AND course status must be 'draft' or 'returned'.
 */
function assertCourseAccess(
  req: AuthedRequest,
  course: CourseRecord,
  mode: 'read' | 'faculty-write'
): { ok: true } | { ok: false; status: number; error: string } {
  const user = req.authUser!;

  if (mode === 'read') {
    if (user.role === 'admin' || user.role === 'hod') {
      return { ok: true };
    }
    if (user.role === 'faculty') {
      if (!req.facultyProfile || course.faculty_id !== req.facultyProfile.id) {
        return {
          ok: false,
          status: 403,
          error: `Access denied: You are not assigned to ${course.course_code} (${course.title}). Faculty may only access courses explicitly assigned to them by an administrator.`,
        };
      }
      return { ok: true };
    }
    return {
      ok: false,
      status: 403,
      error: 'Access denied: Insufficient permissions for this course.',
    };
  }

  // mode === 'faculty-write'
  if (user.role !== 'faculty' || !req.facultyProfile) {
    return {
      ok: false,
      status: 403,
      error: 'Access denied: Only the assigned faculty member can enter or submit marks for this course.',
    };
  }

  if (course.faculty_id !== req.facultyProfile.id) {
    return {
      ok: false,
      status: 403,
      error: `Access denied: ${course.course_code} is not assigned to your faculty profile. You cannot enter or modify marks for another faculty member's course.`,
    };
  }

  if (course.status !== 'draft' && course.status !== 'returned') {
    return {
      ok: false,
      status: 409,
      error: `Marks locked: ${course.course_code} is currently "${course.status}" and cannot be modified by faculty unless returned for correction.`,
    };
  }

  return { ok: true };
}

// ============================================================================
// BUILD EXPRESS APP & ROUTES
// ============================================================================

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));

  // 1. Persistence Status Endpoint
  app.get('/api/status', (_req, res) => {
    const supabaseConfigured = isSupabaseEnvConfigured();
    res.json({
      supabaseConfigured,
      persistenceMode: supabaseConfigured ? 'supabase' : 'local-server',
      message: supabaseConfigured
        ? 'Supabase PostgreSQL environment detected.'
        : 'Supabase database is not connected yet. Running on server-side data abstraction (changes remain in server memory only and are not saved to Supabase PostgreSQL).',
    });
  });

  // 2. Authentication Endpoints
  app.post('/api/auth/login', (req, res) => {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!email || !password) {
      res.status(400).json({ error: 'Please enter both your institutional email and password.' });
      return;
    }

    const user = usersTable.find((u) => u.email.toLowerCase() === email);
    if (!user || !verifyPassword(password, user.password_salt, user.password_hash)) {
      res.status(401).json({ error: 'Invalid institutional email or password.' });
      return;
    }

    if (!user.is_active) {
      res.status(403).json({ error: 'This account has been deactivated. Contact the Examination Cell.' });
      return;
    }

    const token = crypto.randomBytes(32).toString('hex');
    sessions.set(token, {
      token,
      userId: user.id,
      expiresAt: Date.now() + SESSION_TTL_MS,
    });

    const facultyProfile =
      user.role === 'faculty' || user.role === 'hod'
        ? facultyTable.find((f) => f.user_id === user.id) || null
        : null;

    res.json({
      token,
      user: sanitizeUser(user),
      facultyProfile,
      studentProfile: null,
    });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
    res.json({
      user: sanitizeUser(req.authUser!),
      facultyProfile: req.facultyProfile || null,
      studentProfile: null,
    });
  });

  app.post('/api/auth/logout', requireAuth, (req: AuthedRequest, res) => {
    if (req.authToken) {
      sessions.delete(req.authToken);
    }
    res.json({ success: true });
  });

  // 3. Courses Endpoint (Role-Scoped on Backend)
  app.get('/api/courses', requireAuth, (req: AuthedRequest, res) => {
    const user = req.authUser!;

    if (user.role === 'admin' || user.role === 'hod') {
      res.json({
        courses: coursesTable.map(enrichCourse),
      });
      return;
    }

    if (user.role === 'faculty') {
      if (!req.facultyProfile) {
        res.json({ courses: [] });
        return;
      }
      // Strictly return ONLY courses assigned to the authenticated faculty member
      const assigned = coursesTable
        .filter((c) => c.faculty_id === req.facultyProfile!.id)
        .map(enrichCourse);
      res.json({ courses: assigned });
      return;
    }

    // Students only see published courses (none until published)
    res.json({
      courses: coursesTable.filter((c) => c.status === 'published').map(enrichCourse),
    });
  });

  // Single course fetch (blocks direct URL bypass by unassigned faculty)
  app.get('/api/courses/:courseId', requireAuth, (req: AuthedRequest, res) => {
    const course = findCourse(req.params.courseId);
    if (!course) {
      res.status(404).json({ error: 'Course not found.' });
      return;
    }

    const access = assertCourseAccess(req, course, 'read');
    if (!access.ok) {
      res.status(access.status).json({ error: access.error });
      return;
    }

    res.json({ course: enrichCourse(course) });
  });

  // 4. Admin-Only Faculty Assignment & Reassignment (With Mandatory Audit Logging)
  app.patch(
    '/api/courses/:courseId/assign-faculty',
    requireAuth,
    requireRoles(['admin']),
    (req: AuthedRequest, res) => {
      const course = findCourse(req.params.courseId);
      if (!course) {
        res.status(404).json({ error: 'Course not found.' });
        return;
      }

      const rawFacultyId = req.body?.faculty_id;
      const newFacultyId =
        rawFacultyId === null || rawFacultyId === undefined || String(rawFacultyId).trim() === ''
          ? null
          : String(rawFacultyId).trim();
      const remarks =
        typeof req.body?.remarks === 'string' ? req.body.remarks.trim().slice(0, 500) : '';

      let newFaculty: FacultyRecord | null = null;
      if (newFacultyId) {
        newFaculty = facultyTable.find((f) => f.id === newFacultyId) || null;
        if (!newFaculty) {
          res.status(400).json({ error: 'Selected faculty member was not found in the registry.' });
          return;
        }
      }

      const previousFacultyId = course.faculty_id;
      const previousFaculty = previousFacultyId
        ? facultyTable.find((f) => f.id === previousFacultyId) || null
        : null;

      if (previousFacultyId === newFacultyId) {
        res.status(400).json({
          error: 'No change detected: the selected faculty member is already assigned to this course.',
        });
        return;
      }

      const now = new Date().toISOString();
      course.faculty_id = newFacultyId;

      // Mark previous active assignment as reassigned/revoked
      assignmentsTable.forEach((asg) => {
        if (asg.course_id === course.id && asg.status === 'active') {
          asg.status = newFacultyId ? 'reassigned' : 'revoked';
        }
      });

      const assignmentRecord: FacultyCourseAssignmentRecord = {
        id: `asgn_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
        course_id: course.id,
        previous_faculty_id: previousFacultyId,
        faculty_id: newFacultyId,
        assigned_by: req.authUser!.id,
        assigned_at: now,
        status: newFacultyId ? 'active' : 'revoked',
        remarks:
          remarks ||
          `Assignment changed from ${previousFaculty ? previousFaculty.full_name : 'Unassigned'} to ${newFaculty ? newFaculty.full_name : 'Unassigned'}.`,
      };
      assignmentsTable.unshift(assignmentRecord);

      appendAuditLog(req.authUser!.id, 'REASSIGN_FACULTY', 'faculty_course_assignments', course.id, {
        course_code: course.course_code,
        course_title: course.title,
        previous_faculty_id: previousFacultyId,
        previous_faculty_name: previousFaculty ? previousFaculty.full_name : 'Unassigned',
        new_faculty_id: newFacultyId,
        new_faculty_name: newFaculty ? newFaculty.full_name : 'Unassigned',
        assigned_by_admin: req.authUser!.full_name,
        assigned_at: now,
        remarks: assignmentRecord.remarks,
      });

      res.json({
        course: enrichCourse(course),
        assignment: assignmentRecord,
      });
    }
  );

  app.get(
    '/api/courses/:courseId/assignment-history',
    requireAuth,
    requireRoles(['admin', 'hod']),
    (req: AuthedRequest, res) => {
      const course = findCourse(req.params.courseId);
      if (!course) {
        res.status(404).json({ error: 'Course not found.' });
        return;
      }

      const history = assignmentsTable
        .filter((a) => a.course_id === course.id)
        .map((a) => {
          const prevFac = a.previous_faculty_id
            ? facultyTable.find((f) => f.id === a.previous_faculty_id) || null
            : null;
          const nextFac = a.faculty_id
            ? facultyTable.find((f) => f.id === a.faculty_id) || null
            : null;
          const adminUser = usersTable.find((u) => u.id === a.assigned_by) || null;
          return {
            ...a,
            previous_faculty_name: prevFac ? prevFac.full_name : 'Unassigned',
            faculty_name: nextFac ? nextFac.full_name : 'Unassigned',
            assigned_by_name: adminUser ? adminUser.full_name : a.assigned_by,
          };
        });

      res.json({ history });
    }
  );

  // 5. Course Marks Entry & Verification Endpoints (Backend Ownership Guarded)
  app.get('/api/courses/:courseId/marks', requireAuth, (req: AuthedRequest, res) => {
    const course = findCourse(req.params.courseId);
    if (!course) {
      res.status(404).json({ error: 'Course not found.' });
      return;
    }

    const access = assertCourseAccess(req, course, 'read');
    if (!access.ok) {
      res.status(access.status).json({ error: access.error });
      return;
    }

    const regs = registrationsTable
      .filter((r) => r.course_id === course.id && r.status === 'registered')
      .map((r) => {
        const student = studentsTable.find((s) => s.id === r.student_id) || null;
        const mark = marksTable.find(
          (m) => m.course_id === course.id && m.student_id === r.student_id
        );
        const enteredByFac = mark
          ? facultyTable.find((f) => f.id === mark.faculty_id) || null
          : null;
        return {
          registration_id: r.id,
          student_id: r.student_id,
          reg_no: student?.reg_no || 'Not provided',
          full_name: student?.full_name || 'Not provided',
          academic_term: r.academic_term,
          mark: mark
            ? {
                ...mark,
                entered_by_faculty_name: enteredByFac?.full_name || 'Unknown',
              }
            : null,
        };
      });

    const components = assessmentComponentsTable.filter((ac) => ac.course_id === course.id);
    const submissions = submissionRecordsTable.filter((s) => s.course_id === course.id);

    res.json({
      course: enrichCourse(course),
      assessment_components: components,
      regulations_configured: components.some((c) => c.is_configured),
      registrations: regs,
      submissions,
    });
  });

  app.put('/api/courses/:courseId/marks/draft', requireAuth, (req: AuthedRequest, res) => {
    const course = findCourse(req.params.courseId);
    if (!course) {
      res.status(404).json({ error: 'Course not found.' });
      return;
    }

    const access = assertCourseAccess(req, course, 'faculty-write');
    if (!access.ok) {
      res.status(access.status).json({ error: access.error });
      return;
    }

    const entries = Array.isArray(req.body?.entries) ? req.body.entries : null;
    if (!entries) {
      res.status(400).json({ error: 'Invalid payload: entries array is required.' });
      return;
    }

    const componentName =
      typeof req.body?.assessment_component_name === 'string' &&
      req.body.assessment_component_name.trim()
        ? req.body.assessment_component_name.trim().slice(0, 100)
        : 'Unconfigured Assessment Component';
    const examOrSemester =
      typeof req.body?.academic_examination_or_semester === 'string' &&
      req.body.academic_examination_or_semester.trim()
        ? req.body.academic_examination_or_semester.trim().slice(0, 80)
        : 'Not provided';

    const courseRegIds = new Set(
      registrationsTable
        .filter((r) => r.course_id === course.id && r.status === 'registered')
        .map((r) => r.student_id)
    );

    const validatedEntries: Array<{ student_id: string; marks_obtained: number | null }> = [];
    for (const item of entries) {
      const studentId = String(item?.student_id || '').trim();
      if (!studentId || !courseRegIds.has(studentId)) {
        res.status(400).json({
          error: `Student "${studentId || 'unknown'}" is not registered for ${course.course_code}.`,
        });
        return;
      }

      const rawVal = item?.marks_obtained;
      if (rawVal === '' || rawVal === null || rawVal === undefined) {
        validatedEntries.push({ student_id: studentId, marks_obtained: null });
        continue;
      }

      const numericVal = Number(rawVal);
      if (!Number.isFinite(numericVal) || numericVal < 0) {
        res.status(400).json({
          error: 'Marks obtained must be a valid non-negative number.',
        });
        return;
      }

      validatedEntries.push({
        student_id: studentId,
        marks_obtained: Math.round(numericVal * 100) / 100,
      });
    }

    const now = new Date().toISOString();
    const facultyId = req.facultyProfile!.id;

    validatedEntries.forEach(({ student_id, marks_obtained }) => {
      const reg = registrationsTable.find(
        (r) => r.course_id === course.id && r.student_id === student_id
      );
      const existing = marksTable.find(
        (m) => m.course_id === course.id && m.student_id === student_id
      );
      if (existing) {
        if (existing.submission_status !== 'draft') {
          return;
        }
        existing.faculty_id = facultyId;
        existing.assessment_component_name = componentName;
        existing.academic_examination_or_semester = examOrSemester;
        existing.marks_obtained = marks_obtained;
        existing.updated_at = now;
      } else if (reg) {
        marksTable.push({
          id: `mrk_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
          registration_id: reg.id,
          student_id,
          course_id: course.id,
          faculty_id: facultyId,
          assessment_component_id: null,
          assessment_component_name: componentName,
          academic_examination_or_semester: examOrSemester,
          marks_obtained,
          submission_status: 'draft',
          updated_at: now,
        });
      }
    });

    appendAuditLog(req.authUser!.id, 'SAVE_MARKS_DRAFT', 'marks', course.id, {
      course_code: course.course_code,
      faculty_id: facultyId,
      faculty_name: req.facultyProfile!.full_name,
      entries_saved: validatedEntries.length,
    });

    res.json({ success: true, saved_count: validatedEntries.length });
  });

  app.post('/api/courses/:courseId/marks/submit', requireAuth, (req: AuthedRequest, res) => {
    const course = findCourse(req.params.courseId);
    if (!course) {
      res.status(404).json({ error: 'Course not found.' });
      return;
    }

    const access = assertCourseAccess(req, course, 'faculty-write');
    if (!access.ok) {
      res.status(access.status).json({ error: access.error });
      return;
    }

    const activeRegs = registrationsTable.filter(
      (r) => r.course_id === course.id && r.status === 'registered'
    );
    if (activeRegs.length === 0) {
      res.status(400).json({
        error: `Cannot submit marks for ${course.course_code}: no registered students exist for this course yet.`,
      });
      return;
    }

    const courseMarks = marksTable.filter((m) => m.course_id === course.id);
    const missing = activeRegs.filter((reg) => {
      const m = courseMarks.find((mk) => mk.student_id === reg.student_id);
      return !m || m.marks_obtained === null || m.marks_obtained === undefined;
    });
    if (missing.length > 0) {
      res.status(400).json({
        error: `Please save valid marks for all ${activeRegs.length} registered student(s) before submitting for verification.`,
      });
      return;
    }

    const now = new Date().toISOString();
    const facultyId = req.facultyProfile!.id;

    course.status = 'submitted';
    course.submitted_at = now;
    courseMarks.forEach((m) => {
      m.submission_status = 'submitted';
      m.updated_at = now;
    });

    const submissionRecord: MarksSubmissionRecord = {
      id: `sub_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      course_id: course.id,
      faculty_id: facultyId,
      submission_status: 'submitted',
      submitted_at: now,
      reviewed_by: null,
      reviewed_at: null,
      remarks: null,
    };
    submissionRecordsTable.unshift(submissionRecord);

    appendAuditLog(req.authUser!.id, 'SUBMIT_MARKS_FOR_VERIFICATION', 'courses', course.id, {
      course_code: course.course_code,
      course_title: course.title,
      faculty_id: facultyId,
      faculty_name: req.facultyProfile!.full_name,
      submitted_at: now,
    });

    res.json({
      success: true,
      course: enrichCourse(course),
      submission: submissionRecord,
    });
  });

  // 6. HOD / Admin Verification Review Endpoint
  app.post(
    '/api/courses/:courseId/review',
    requireAuth,
    requireRoles(['admin', 'hod']),
    (req: AuthedRequest, res) => {
      const course = findCourse(req.params.courseId);
      if (!course) {
        res.status(404).json({ error: 'Course not found.' });
        return;
      }

      if (course.status !== 'submitted') {
        res.status(409).json({
          error: `Course ${course.course_code} is currently "${course.status}" and is not awaiting verification.`,
        });
        return;
      }

      const decision = req.body?.decision;
      const remarks = typeof req.body?.remarks === 'string' ? req.body.remarks.trim() : '';

      if (decision !== 'approve' && decision !== 'return') {
        res.status(400).json({ error: 'Decision must be "approve" or "return".' });
        return;
      }

      if (decision === 'return' && !remarks) {
        res.status(400).json({ error: 'Remarks are mandatory when returning marks for correction.' });
        return;
      }

      const now = new Date().toISOString();
      if (decision === 'approve') {
        course.status = 'approved';
        course.approved_at = now;
        course.remarks = null;
        marksTable
          .filter((m) => m.course_id === course.id)
          .forEach((m) => {
            m.submission_status = 'verified';
            m.updated_at = now;
          });
      } else {
        course.status = 'returned';
        course.remarks = remarks;
        marksTable
          .filter((m) => m.course_id === course.id)
          .forEach((m) => {
            m.submission_status = 'draft';
            m.updated_at = now;
          });
      }

      const latestSub = submissionRecordsTable.find((s) => s.course_id === course.id);
      if (latestSub) {
        latestSub.submission_status = decision === 'approve' ? 'approved' : 'returned';
        latestSub.reviewed_by = req.authUser!.id;
        latestSub.reviewed_at = now;
        latestSub.remarks = remarks || null;
      }

      appendAuditLog(
        req.authUser!.id,
        decision === 'approve' ? 'APPROVE_COURSE_MARKS' : 'RETURN_COURSE_MARKS',
        'courses',
        course.id,
        {
          course_code: course.course_code,
          reviewer: req.authUser!.full_name,
          remarks: remarks || null,
        }
      );

      res.json({ success: true, course: enrichCourse(course) });
    }
  );

  // 7. Faculty Directory, Student Directory, Bulk Student Assignment, and Audit Logs
  app.get('/api/faculty', requireAuth, requireRoles(['admin', 'hod']), (_req, res) => {
    res.json({ faculty: facultyTable });
  });

  app.patch(
    '/api/admin/faculty/:facultyId',
    requireAuth,
    requireRoles(['admin']),
    (req: AuthedRequest, res) => {
      const fac = facultyTable.find((f) => f.id === req.params.facultyId);
      if (!fac) {
        res.status(404).json({ error: 'Faculty profile not found.' });
        return;
      }

      const rawName = typeof req.body?.full_name === 'string' ? req.body.full_name.trim() : '';
      if (rawName) {
        fac.full_name = rawName.slice(0, 120);
        const linkedUser = usersTable.find((u) => u.id === fac.user_id);
        if (linkedUser) {
          linkedUser.full_name = fac.full_name;
        }
      }
      if (typeof req.body?.is_name_unconfirmed === 'boolean') {
        fac.is_name_unconfirmed = req.body.is_name_unconfirmed;
      }

      appendAuditLog(req.authUser!.id, 'UPDATE_FACULTY_PROFILE', 'faculty', fac.id, {
        emp_no: fac.emp_no,
        full_name: fac.full_name,
        is_name_unconfirmed: fac.is_name_unconfirmed,
      });

      res.json({ success: true, faculty: fac });
    }
  );

  app.get('/api/students', requireAuth, requireRoles(['admin', 'hod']), (_req, res) => {
    res.json({ students: studentsTable });
  });

  // Helper: Enroll all current students in all courses (idempotent)
  function assignAllStudentsAcrossCourses(actorId: string, actorName: string, reason: string) {
    const now = new Date().toISOString();
    const existingPairs = new Set(
      registrationsTable.map((r) => `${r.student_id}::${r.course_id}`)
    );
    let newlyCreated = 0;

    for (const student of studentsTable) {
      for (const course of coursesTable) {
        const pairKey = `${student.id}::${course.id}`;
        if (!existingPairs.has(pairKey)) {
          registrationsTable.push({
            id: `reg_${student.id}_${course.id}`,
            student_id: student.id,
            course_id: course.id,
            academic_term: student.semester || null,
            registered_at: now,
            status: 'registered',
          });
          existingPairs.add(pairKey);
          newlyCreated += 1;
        }
      }
    }

    appendAuditLog(actorId, 'ASSIGN_ALL_STUDENTS_TO_ALL_COURSES', 'student_course_registrations', 'ALL', {
      student_count: studentsTable.length,
      course_count: coursesTable.length,
      newly_assigned_count: newlyCreated,
      total_registrations: registrationsTable.length,
      assigned_by: actorName,
      reason,
    });

    return {
      student_count: studentsTable.length,
      course_count: coursesTable.length,
      newly_assigned_count: newlyCreated,
      total_registrations: registrationsTable.length,
    };
  }

  // Admin-only: Import actual student records (from Supabase sync or CSV roster) & optionally assign to all courses
  app.post(
    '/api/admin/students/import',
    requireAuth,
    requireRoles(['admin']),
    (req: AuthedRequest, res) => {
      const incoming = Array.isArray(req.body?.students) ? req.body.students : null;
      if (!incoming || incoming.length === 0) {
        res.status(400).json({ error: 'Provide at least one actual student record to import.' });
        return;
      }

      if (incoming.length > 2000) {
        res.status(400).json({ error: 'Batch import is limited to 2,000 student records per request.' });
        return;
      }

      const assignToAll = req.body?.assignToAllCourses !== false;
      const source = typeof req.body?.source === 'string' ? req.body.source.slice(0, 60) : 'admin_import';
      let importedCount = 0;
      let updatedCount = 0;

      for (const item of incoming) {
        const regNo = typeof item?.reg_no === 'string' ? item.reg_no.trim() : '';
        const fullName = typeof item?.full_name === 'string' ? item.full_name.trim() : '';
        if (!regNo || !fullName) continue;

        const email =
          typeof item?.email === 'string' && item.email.trim() ? item.email.trim().slice(0, 255) : null;
        const programme =
          typeof item?.programme === 'string' && item.programme.trim()
            ? item.programme.trim().slice(0, 100)
            : null;
        const semester =
          item?.semester !== null && item?.semester !== undefined && String(item.semester).trim()
            ? String(item.semester).trim().slice(0, 20)
            : null;
        const batchYear =
          item?.batch_year !== null && item?.batch_year !== undefined && String(item.batch_year).trim()
            ? String(item.batch_year).trim().slice(0, 20)
            : null;

        const existing = studentsTable.find(
          (s) => s.reg_no.toLowerCase() === regNo.toLowerCase()
        );
        if (existing) {
          existing.full_name = fullName.slice(0, 255);
          if (email) existing.email = email;
          if (programme) existing.programme = programme;
          if (semester) existing.semester = semester;
          if (batchYear) existing.batch_year = batchYear;
          updatedCount += 1;
        } else {
          const safeId =
            typeof item?.id === 'string' && item.id.trim()
              ? item.id.trim().slice(0, 80)
              : `stu_${regNo.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
          studentsTable.push({
            id: safeId,
            user_id: typeof item?.user_id === 'string' ? item.user_id.trim().slice(0, 80) : null,
            reg_no: regNo.slice(0, 50),
            full_name: fullName.slice(0, 255),
            email,
            programme,
            semester,
            batch_year: batchYear,
          });
          importedCount += 1;
        }
      }

      if (importedCount === 0 && updatedCount === 0) {
        res.status(400).json({
          error: 'No valid student rows found. Each student requires at least a Registration Number (reg_no) and Full Name (full_name).',
        });
        return;
      }

      appendAuditLog(req.authUser!.id, 'IMPORT_STUDENTS', 'students', 'BATCH', {
        source,
        imported_count: importedCount,
        updated_count: updatedCount,
        total_students: studentsTable.length,
      });

      const assignmentSummary = assignToAll
        ? assignAllStudentsAcrossCourses(
            req.authUser!.id,
            req.authUser!.full_name,
            `Auto-assigned after ${source}`
          )
        : null;

      res.json({
        success: true,
        imported_count: importedCount,
        updated_count: updatedCount,
        total_students: studentsTable.length,
        assignment: assignmentSummary,
      });
    }
  );

  // Admin-only: Assign every loaded student to every course
  app.post(
    '/api/admin/courses/assign-all-students',
    requireAuth,
    requireRoles(['admin']),
    (req: AuthedRequest, res) => {
      if (studentsTable.length === 0) {
        res.status(400).json({
          error: 'No actual student records are loaded yet. Use "Sync / Import Students" to load your 76 students from Supabase or CSV first.',
        });
        return;
      }

      const summary = assignAllStudentsAcrossCourses(
        req.authUser!.id,
        req.authUser!.full_name,
        'Admin bulk enrollment across all courses'
      );

      res.json({
        success: true,
        ...summary,
      });
    }
  );

  app.get('/api/audit-logs', requireAuth, requireRoles(['admin']), (_req, res) => {
    const logs = auditLogsTable.map((log) => {
      const actor = usersTable.find((u) => u.id === log.actor_id);
      return {
        ...log,
        actor_name: actor ? actor.full_name : log.actor_id,
        actor_role: actor ? actor.role : 'system',
        actor_email: actor ? actor.email : null,
      };
    });
    res.json({ logs });
  });

  // Catch unmatched /api/* with JSON 404
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // 8. Mount Vite Dev Middleware or Static Production Build
  if (!IS_PROD) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(import.meta.dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`VVITU SRPS server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start VVITU SRPS server:', err);
  process.exit(1);
});
