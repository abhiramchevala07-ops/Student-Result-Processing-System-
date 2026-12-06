-- ============================================================================
-- VVITU Student Result Processing System (SRPS)
-- Normalized PostgreSQL Database Schema, Actual 9 Courses Seed, RLS & RPCs
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. USERS (Mirrors auth.users with RBAC)
CREATE TABLE IF NOT EXISTS public.users (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name VARCHAR(255) NOT NULL,
  email VARCHAR(255) UNIQUE NOT NULL,
  role VARCHAR(30) NOT NULL CHECK (role IN ('admin', 'hod', 'faculty', 'student')),
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. FACULTY PROFILES
CREATE TABLE IF NOT EXISTS public.faculty (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID UNIQUE REFERENCES public.users(id) ON DELETE CASCADE,
  emp_no VARCHAR(50) UNIQUE NOT NULL,
  full_name VARCHAR(255) NOT NULL,
  is_name_unconfirmed BOOLEAN NOT NULL DEFAULT false,
  department VARCHAR(100), -- NULL until provided
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3. COURSES (Unique course codes; missing attributes remain NULL)
CREATE TABLE IF NOT EXISTS public.courses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  course_code VARCHAR(30) UNIQUE NOT NULL,
  title VARCHAR(255) NOT NULL,
  department VARCHAR(100),       -- NULL when not provided
  semester VARCHAR(20),          -- NULL when not provided
  credits NUMERIC(3,1),          -- NULL when not provided
  course_category VARCHAR(50),   -- NULL when not provided
  faculty_id UUID REFERENCES public.faculty(id) ON DELETE SET NULL,
  status VARCHAR(30) NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'submitted', 'returned', 'approved', 'processed', 'published')),
  remarks TEXT,
  cohort_mean NUMERIC(6,2),
  cohort_sd NUMERIC(6,2),
  submitted_at TIMESTAMPTZ,
  approved_at TIMESTAMPTZ,
  processed_at TIMESTAMPTZ,
  published_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Safe column upgrades for existing SRPS Supabase databases (preserves all existing students)
ALTER TABLE public.faculty ADD COLUMN IF NOT EXISTS full_name VARCHAR(255);
ALTER TABLE public.faculty ADD COLUMN IF NOT EXISTS is_name_unconfirmed BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE public.faculty ADD COLUMN IF NOT EXISTS department VARCHAR(100);
ALTER TABLE public.courses ADD COLUMN IF NOT EXISTS department VARCHAR(100);
ALTER TABLE public.courses ADD COLUMN IF NOT EXISTS semester VARCHAR(20);
ALTER TABLE public.courses ADD COLUMN IF NOT EXISTS credits NUMERIC(3,1);
ALTER TABLE public.courses ADD COLUMN IF NOT EXISTS course_category VARCHAR(50);

-- 4. FACULTY-COURSE ASSIGNMENTS (Full history with responsible Admin & Timestamp)
CREATE TABLE IF NOT EXISTS public.faculty_course_assignments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  course_id UUID NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  previous_faculty_id UUID REFERENCES public.faculty(id) ON DELETE SET NULL,
  faculty_id UUID REFERENCES public.faculty(id) ON DELETE SET NULL,
  assigned_by UUID NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  status VARCHAR(20) NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'reassigned', 'revoked')),
  remarks TEXT
);

CREATE INDEX IF NOT EXISTS idx_fca_course ON public.faculty_course_assignments (course_id, assigned_at DESC);

-- 5. STUDENTS (Populated only when actual student records are imported)
CREATE TABLE IF NOT EXISTS public.students (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID UNIQUE REFERENCES public.users(id) ON DELETE CASCADE,
  reg_no VARCHAR(50) UNIQUE NOT NULL,
  programme VARCHAR(100),
  semester VARCHAR(20),
  batch_year VARCHAR(20),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 6. STUDENT COURSE REGISTRATIONS
CREATE TABLE IF NOT EXISTS public.student_course_registrations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id UUID NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  course_id UUID NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  academic_term VARCHAR(50),
  registered_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  status VARCHAR(30) NOT NULL DEFAULT 'registered'
    CHECK (status IN ('registered', 'dropped', 'withdrawn')),
  UNIQUE (student_id, course_id)
);

-- 7. ASSESSMENT COMPONENTS (Configurable; max_marks & weightage stay NULL until regulations provided)
CREATE TABLE IF NOT EXISTS public.assessment_components (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  course_id UUID NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  component_name VARCHAR(100) NOT NULL,
  max_marks NUMERIC(5,2),
  weightage NUMERIC(5,2),
  is_configured BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (course_id, component_name)
);

-- 8. MARKS (Normalized via student_id, course_id, faculty_id — never unlinked faculty text)
CREATE TABLE IF NOT EXISTS public.marks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  registration_id UUID NOT NULL REFERENCES public.student_course_registrations(id) ON DELETE CASCADE,
  student_id UUID NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  course_id UUID NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  faculty_id UUID NOT NULL REFERENCES public.faculty(id) ON DELETE RESTRICT,
  assessment_component_id UUID REFERENCES public.assessment_components(id) ON DELETE SET NULL,
  academic_examination_or_semester VARCHAR(80),
  marks_obtained NUMERIC(6,2) CHECK (marks_obtained IS NULL OR marks_obtained >= 0),
  submission_status VARCHAR(30) NOT NULL DEFAULT 'draft'
    CHECK (submission_status IN ('draft', 'submitted', 'verified', 'published')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (registration_id, assessment_component_id)
);

CREATE INDEX IF NOT EXISTS idx_marks_course ON public.marks (course_id);
CREATE INDEX IF NOT EXISTS idx_marks_faculty ON public.marks (faculty_id);

-- 9. MARKS SUBMISSION RECORDS
CREATE TABLE IF NOT EXISTS public.marks_submission_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  course_id UUID NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  faculty_id UUID NOT NULL REFERENCES public.faculty(id) ON DELETE RESTRICT,
  submission_status VARCHAR(30) NOT NULL DEFAULT 'submitted'
    CHECK (submission_status IN ('submitted', 'approved', 'returned')),
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  reviewed_by UUID REFERENCES public.users(id),
  reviewed_at TIMESTAMPTZ,
  remarks TEXT
);

-- 10. AUDIT LOGS
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id UUID REFERENCES public.users(id),
  action VARCHAR(100) NOT NULL,
  entity VARCHAR(100) NOT NULL,
  entity_id VARCHAR(100),
  details JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ============================================================================
-- ACTUAL COURSE & FACULTY SEED (NO FABRICATED METADATA OR STUDENTS)
-- ============================================================================

INSERT INTO public.courses (course_code, title, status)
VALUES
  ('MAT1.201', 'Complex Variables and Linear Algebra', 'draft'),
  ('CSEL201',  'Discrete Mathematical Structures', 'draft'),
  ('CSEL202',  'Object Oriented Programming in Java', 'draft'),
  ('CSEL203',  'Data Structures and Algorithms', 'draft'),
  ('CSEL204',  'Computer Organization and Architecture', 'draft'),
  ('CSEL207',  'Software Engineering', 'draft'),
  ('HSMI101',  'Quantitative Skills', 'draft'),
  ('HSML103',  'Universal Human Values', 'draft'),
  ('HSMN103',  'Burlington', 'draft')
ON CONFLICT (course_code) DO NOTHING;

INSERT INTO public.faculty (emp_no, full_name, is_name_unconfirmed)
VALUES
  ('FAC-MAT-01',  'Ch. Nagarat...', false),
  ('FAC-CSE-201', 'Ch. Maheswari', false),
  ('FAC-CSE-202', 'K. RajaniDevi', false),
  ('FAC-CSE-203', 'K. P. Babu', false),
  ('FAC-CSE-204', 'Venkata Hanuman', false),
  ('FAC-CSE-207', 'P. Srinivasa Rao', false),
  ('FAC-HSM-101', 'B. Srinivasa Rao', false),
  ('FAC-HSM-103', 'B. Sireesha', false),
  ('FAC-HSN-103', 'P. V. Dharmarajan', false)
ON CONFLICT (emp_no) DO UPDATE
SET full_name = EXCLUDED.full_name,
    is_name_unconfirmed = EXCLUDED.is_name_unconfirmed;

UPDATE public.courses c SET faculty_id = f.id FROM public.faculty f WHERE c.course_code = 'MAT1.201' AND f.emp_no = 'FAC-MAT-01';
UPDATE public.courses c SET faculty_id = f.id FROM public.faculty f WHERE c.course_code = 'CSEL201'  AND f.emp_no = 'FAC-CSE-201';
UPDATE public.courses c SET faculty_id = f.id FROM public.faculty f WHERE c.course_code = 'CSEL202'  AND f.emp_no = 'FAC-CSE-202';
UPDATE public.courses c SET faculty_id = f.id FROM public.faculty f WHERE c.course_code = 'CSEL203'  AND f.emp_no = 'FAC-CSE-203';
UPDATE public.courses c SET faculty_id = f.id FROM public.faculty f WHERE c.course_code = 'CSEL204'  AND f.emp_no = 'FAC-CSE-204';
UPDATE public.courses c SET faculty_id = f.id FROM public.faculty f WHERE c.course_code = 'CSEL207'  AND f.emp_no = 'FAC-CSE-207';
UPDATE public.courses c SET faculty_id = f.id FROM public.faculty f WHERE c.course_code = 'HSMI101'  AND f.emp_no = 'FAC-HSM-101';
UPDATE public.courses c SET faculty_id = f.id FROM public.faculty f WHERE c.course_code = 'HSML103'  AND f.emp_no = 'FAC-HSM-103';
UPDATE public.courses c SET faculty_id = f.id FROM public.faculty f WHERE c.course_code = 'HSMN103'  AND f.emp_no = 'FAC-HSN-103';

-- Assign ALL existing students in public.students (e.g., all 76 students) to all 9 actual courses
INSERT INTO public.student_course_registrations (student_id, course_id, academic_term, status)
SELECT s.id, c.id, s.semester::text, 'registered'
FROM public.students s
CROSS JOIN public.courses c
WHERE c.course_code IN (
  'MAT1.201', 'CSEL201', 'CSEL202', 'CSEL203', 'CSEL204',
  'CSEL207', 'HSMI101', 'HSML103', 'HSMN103'
)
ON CONFLICT (student_id, course_id) DO NOTHING;

-- Also sync into legacy public.enrollments table if present in existing database
DO $$
BEGIN
  IF to_regclass('public.enrollments') IS NOT NULL THEN
    INSERT INTO public.enrollments (student_id, course_id)
    SELECT s.id, c.id
    FROM public.students s
    CROSS JOIN public.courses c
    WHERE c.course_code IN (
      'MAT1.201', 'CSEL201', 'CSEL202', 'CSEL203', 'CSEL204',
      'CSEL207', 'HSMI101', 'HSML103', 'HSMN103'
    )
    ON CONFLICT DO NOTHING;
  END IF;
END $$;

-- ============================================================================
-- SECURITY HELPER RPCs (SERVER-SIDE ENFORCEMENT IN POSTGRESQL)
-- ============================================================================

-- Admin-only faculty reassignment with atomic assignment history & audit log
CREATE OR REPLACE FUNCTION public.assign_faculty_to_course(
  p_course_id UUID,
  p_faculty_id UUID,
  p_remarks TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_admin_role TEXT;
  v_prev_faculty UUID;
  v_course_code TEXT;
  v_course_title TEXT;
BEGIN
  SELECT role INTO v_admin_role FROM public.users WHERE id = auth.uid() AND is_active = true;
  IF v_admin_role IS DISTINCT FROM 'admin' THEN
    RAISE EXCEPTION 'Access denied: Only administrators may assign or reassign faculty.';
  END IF;

  SELECT faculty_id, course_code, title INTO v_prev_faculty, v_course_code, v_course_title
  FROM public.courses WHERE id = p_course_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Course not found.';
  END IF;

  UPDATE public.courses
  SET faculty_id = p_faculty_id, updated_at = now()
  WHERE id = p_course_id;

  UPDATE public.faculty_course_assignments
  SET status = CASE WHEN p_faculty_id IS NULL THEN 'revoked' ELSE 'reassigned' END
  WHERE course_id = p_course_id AND status = 'active';

  INSERT INTO public.faculty_course_assignments (
    course_id, previous_faculty_id, faculty_id, assigned_by, status, remarks
  ) VALUES (
    p_course_id, v_prev_faculty, p_faculty_id, auth.uid(),
    CASE WHEN p_faculty_id IS NULL THEN 'revoked' ELSE 'active' END,
    p_remarks
  );

  INSERT INTO public.audit_logs (actor_id, action, entity, entity_id, details)
  VALUES (
    auth.uid(),
    'REASSIGN_FACULTY',
    'faculty_course_assignments',
    p_course_id::text,
    jsonb_build_object(
      'course_code', v_course_code,
      'course_title', v_course_title,
      'previous_faculty_id', v_prev_faculty,
      'new_faculty_id', p_faculty_id,
      'remarks', p_remarks
    )
  );
END;
$$;

-- Admin-only RPC to enroll every student in public.students into all courses
CREATE OR REPLACE FUNCTION public.assign_all_students_to_all_courses()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_admin_role TEXT;
  v_student_count INT;
  v_course_count INT;
  v_inserted INT;
BEGIN
  SELECT role INTO v_admin_role FROM public.users WHERE id = auth.uid() AND is_active = true;
  IF v_admin_role IS DISTINCT FROM 'admin' THEN
    RAISE EXCEPTION 'Access denied: Only administrators may bulk-assign students to courses.';
  END IF;

  INSERT INTO public.student_course_registrations (student_id, course_id, academic_term, status)
  SELECT s.id, c.id, s.semester::text, 'registered'
  FROM public.students s
  CROSS JOIN public.courses c
  ON CONFLICT (student_id, course_id) DO NOTHING;

  GET DIAGNOSTICS v_inserted = ROW_COUNT;

  IF to_regclass('public.enrollments') IS NOT NULL THEN
    INSERT INTO public.enrollments (student_id, course_id)
    SELECT s.id, c.id
    FROM public.students s
    CROSS JOIN public.courses c
    ON CONFLICT DO NOTHING;
  END IF;

  SELECT count(*) INTO v_student_count FROM public.students;
  SELECT count(*) INTO v_course_count FROM public.courses;

  INSERT INTO public.audit_logs (actor_id, action, entity, entity_id, details)
  VALUES (
    auth.uid(),
    'ASSIGN_ALL_STUDENTS_TO_ALL_COURSES',
    'student_course_registrations',
    'ALL',
    jsonb_build_object(
      'student_count', v_student_count,
      'course_count', v_course_count,
      'newly_assigned_count', v_inserted
    )
  );

  RETURN jsonb_build_object(
    'student_count', v_student_count,
    'course_count', v_course_count,
    'newly_assigned_count', v_inserted
  );
END;
$$;

-- ============================================================================
-- ROW LEVEL SECURITY (RLS) POLICIES
-- ============================================================================

ALTER TABLE public.courses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.faculty ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.faculty_course_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_course_registrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.assessment_components ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marks_submission_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- Courses: Admin & HOD view all; Faculty view ONLY their assigned courses
DROP POLICY IF EXISTS "Courses scoped by role and faculty assignment" ON public.courses;
CREATE POLICY "Courses scoped by role and faculty assignment"
  ON public.courses FOR SELECT TO authenticated
  USING (
    EXISTS (SELECT 1 FROM public.users WHERE id = auth.uid() AND role IN ('admin', 'hod'))
    OR faculty_id IN (SELECT id FROM public.faculty WHERE user_id = auth.uid())
    OR (
      status = 'published'
      AND EXISTS (
        SELECT 1 FROM public.student_course_registrations r
        JOIN public.students s ON s.id = r.student_id
        WHERE r.course_id = courses.id AND s.user_id = auth.uid()
      )
    )
  );

DROP POLICY IF EXISTS "Courses assignable only by administrators" ON public.courses;
CREATE POLICY "Courses assignable only by administrators"
  ON public.courses FOR UPDATE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.users WHERE id = auth.uid() AND role = 'admin'))
  WITH CHECK (EXISTS (SELECT 1 FROM public.users WHERE id = auth.uid() AND role = 'admin'));

-- Faculty-Course Assignment History: Admin/HOD read, Admin write
DROP POLICY IF EXISTS "Assignments readable by admin and hod" ON public.faculty_course_assignments;
CREATE POLICY "Assignments readable by admin and hod"
  ON public.faculty_course_assignments FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.users WHERE id = auth.uid() AND role IN ('admin', 'hod')));

DROP POLICY IF EXISTS "Assignments writable only by admin" ON public.faculty_course_assignments;
CREATE POLICY "Assignments writable only by admin"
  ON public.faculty_course_assignments FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.users WHERE id = auth.uid() AND role = 'admin'))
  WITH CHECK (EXISTS (SELECT 1 FROM public.users WHERE id = auth.uid() AND role = 'admin'));

-- Marks: Strict ownership enforcement — Faculty can ONLY read/write marks for courses assigned to them
DROP POLICY IF EXISTS "Marks readable by admin hod or assigned faculty" ON public.marks;
CREATE POLICY "Marks readable by admin hod or assigned faculty"
  ON public.marks FOR SELECT TO authenticated
  USING (
    EXISTS (SELECT 1 FROM public.users WHERE id = auth.uid() AND role IN ('admin', 'hod'))
    OR EXISTS (
      SELECT 1 FROM public.courses c
      JOIN public.faculty f ON f.id = c.faculty_id
      WHERE c.id = marks.course_id AND f.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "Marks writable only by assigned faculty on draft or returned courses" ON public.marks;
CREATE POLICY "Marks writable only by assigned faculty on draft or returned courses"
  ON public.marks FOR ALL TO authenticated
  USING (
    faculty_id IN (SELECT id FROM public.faculty WHERE user_id = auth.uid())
    AND submission_status = 'draft'
    AND EXISTS (
      SELECT 1 FROM public.courses c
      WHERE c.id = marks.course_id
        AND c.faculty_id = marks.faculty_id
        AND c.status IN ('draft', 'returned')
    )
  )
  WITH CHECK (
    faculty_id IN (SELECT id FROM public.faculty WHERE user_id = auth.uid())
    AND submission_status IN ('draft', 'submitted')
    AND EXISTS (
      SELECT 1 FROM public.courses c
      WHERE c.id = marks.course_id
        AND c.faculty_id = marks.faculty_id
        AND c.status IN ('draft', 'returned')
    )
  );

-- Audit logs: Admin read-only
DROP POLICY IF EXISTS "Audit logs readable by admin" ON public.audit_logs;
CREATE POLICY "Audit logs readable by admin"
  ON public.audit_logs FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.users WHERE id = auth.uid() AND role = 'admin'));
