import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { srpsData, computeCohortResults, EXAM_REGULATIONS } from './data-layer.js';

// ============================================================================
// VVITU Student Result Processing System (SRPS) — Main Application Controller
// Preserves the existing VVIT ERP UI, light/dark themes, HOD verification,
// and Student Portal printable/PDF/CSV workflows while integrating:
//   - Actual 9 courses & assigned faculty (with unconfirmed flag on Ch. Nagarat...)
//   - Admin Course Management, Faculty Assignment Modal & Submission Tracking
//   - Backend-enforced Faculty-Specific Course Access & Direct URL Protection
//   - Configurable Course-Specific Marks Entry (no invented grading rules/max marks)
// ============================================================================

const GRADE_POINTS = {
  O: 10,
  S: 10,
  EX: 10,
  'A+': 9,
  A: 8,
  'B+': 7,
  B: 6,
  C: 5,
  P: 4,
  D: 4,
  F: 0,
  AB: 0,
  FAIL: 0,
};

const STATUS_LABELS = {
  draft: 'Draft',
  submitted: 'Submitted',
  returned: 'Returned',
  approved: 'Approved',
  processed: 'Processed',
  published: 'Published',
  verified: 'Verified',
};

// ============================================================================
// APPLICATION STATE
// ============================================================================
const state = {
  session: null,
  user: null, // { id, full_name, email, role, is_active }
  publicView: 'landing', // 'landing' | 'login'
  studentProfile: null,
  facultyProfile: null,

  // Admin state
  adminTab: 'courses',
  adminCourses: [],
  adminStatusFilter: 'all',
  adminSelectedCourse: null,
  adminWorkspaceData: null,
  adminStudents: [],
  adminFaculty: [],
  adminAuditLogs: [],
  assignModalCourse: null,
  syncTab: 'supabase',
  editFacultyTarget: null,

  // Faculty state
  facultyCourses: [],
  facultySelectedCourse: null,
  facultyWorkspaceData: null,

  // HOD state
  hodCourses: [],
  hodFilter: 'submitted',
  hodSelectedCourse: null,
  hodWorkspaceData: null,

  // Student state
  studentResults: [],
};

// ============================================================================
// DOM REFERENCES
// ============================================================================
const el = {
  // Header
  brandHome: document.getElementById('brand-home'),
  btnThemeToggle: document.getElementById('btn-theme-toggle'),
  themeIconMoon: document.getElementById('theme-icon-moon'),
  themeIconSun: document.getElementById('theme-icon-sun'),
  headerNav: document.getElementById('header-nav'),
  btnHeaderHome: document.getElementById('btn-header-home'),
  btnHeaderLogin: document.getElementById('btn-header-login'),
  headerUserMeta: document.getElementById('header-user-meta'),
  btnSignOut: document.getElementById('btn-sign-out'),

  globalAlertWrap: document.getElementById('global-alert-wrap'),
  globalAlert: document.getElementById('global-alert'),
  globalAlertTitle: document.getElementById('global-alert-title'),
  globalAlertMessage: document.getElementById('global-alert-message'),
  btnDismissAlert: document.getElementById('btn-dismiss-alert'),

  viewLanding: document.getElementById('view-landing'),
  viewLogin: document.getElementById('view-login'),
  viewAdmin: document.getElementById('view-admin'),
  viewFaculty: document.getElementById('view-faculty'),
  viewHod: document.getElementById('view-hod'),
  viewStudent: document.getElementById('view-student'),
  btnLoginBackHome: document.getElementById('btn-login-back-home'),

  // Login
  loginError: document.getElementById('login-error'),
  loginErrorText: document.getElementById('login-error-text'),
  loginForm: document.getElementById('login-form'),
  loginEmail: document.getElementById('login-email'),
  loginPassword: document.getElementById('login-password'),
  btnLoginSubmit: document.getElementById('btn-login-submit'),

  // Admin KPIs & Tabs
  kpiAdminTotalCourses: document.getElementById('kpi-admin-total-courses'),
  kpiAdminAssignedFaculty: document.getElementById('kpi-admin-assigned-faculty'),
  kpiAdminUnassignedCourses: document.getElementById('kpi-admin-unassigned-courses'),
  kpiAdminPendingVerification: document.getElementById('kpi-admin-pending-verification'),

  adminTabCourses: document.getElementById('admin-tab-courses'),
  adminTabProcessing: document.getElementById('admin-tab-processing'),
  adminTabMaster: document.getElementById('admin-tab-master'),
  adminTabAudit: document.getElementById('admin-tab-audit'),

  adminCourseSearch: document.getElementById('admin-course-search'),
  adminStatusFilter: document.getElementById('admin-course-status-filter'),
  btnAdminRefreshCourses: document.getElementById('btn-admin-refresh-courses'),
  adminCoursesTbody: document.getElementById('admin-courses-tbody'),
  adminTrackingTbody: document.getElementById('admin-tracking-tbody'),

  adminCourseWorkspace: document.getElementById('admin-course-workspace'),
  adminWsCode: document.getElementById('admin-ws-code'),
  adminWsTitle: document.getElementById('admin-ws-title'),
  adminWsStatusBadge: document.getElementById('admin-ws-status-badge'),
  adminWsMeta: document.getElementById('admin-ws-meta'),
  adminWsMean: document.getElementById('admin-ws-mean'),
  adminWsSd: document.getElementById('admin-ws-sd'),
  adminWsCount: document.getElementById('admin-ws-count'),
  adminWsNotice: document.getElementById('admin-ws-notice'),
  adminWsNoticeTitle: document.getElementById('admin-ws-notice-title'),
  adminWsNoticeText: document.getElementById('admin-ws-notice-text'),
  adminMarksTbody: document.getElementById('admin-marks-tbody'),
  adminWsActions: document.getElementById('admin-ws-actions'),
  btnAdminSaveExternal: document.getElementById('btn-admin-save-external'),
  btnAdminCalculate: document.getElementById('btn-admin-calculate'),
  btnAdminPublish: document.getElementById('btn-admin-publish'),

  adminStudentsCount: document.getElementById('admin-students-count'),
  adminStudentSearch: document.getElementById('admin-student-search'),
  btnAdminRefreshMaster: document.getElementById('btn-admin-refresh-master'),
  adminStudentsTbody: document.getElementById('admin-students-tbody'),
  adminFacultyCount: document.getElementById('admin-faculty-count'),
  adminFacultySearch: document.getElementById('admin-faculty-search'),
  adminFacultyTbody: document.getElementById('admin-faculty-tbody'),

  adminAuditSearch: document.getElementById('admin-audit-search'),
  btnAdminRefreshAudit: document.getElementById('btn-admin-refresh-audit'),
  adminAuditTbody: document.getElementById('admin-audit-tbody'),

  // Assign Faculty Modal
  assignModal: document.getElementById('assign-faculty-modal'),
  assignModalTitle: document.getElementById('assign-modal-title'),
  assignModalSubtitle: document.getElementById('assign-modal-subtitle'),
  assignModalError: document.getElementById('assign-modal-error'),
  assignModalErrorText: document.getElementById('assign-modal-error-text'),
  assignFacultySelect: document.getElementById('assign-faculty-select'),
  assignFacultyRemarks: document.getElementById('assign-faculty-remarks'),
  assignHistoryList: document.getElementById('assign-history-list'),
  btnAssignClose: document.getElementById('btn-assign-close'),
  btnAssignCancel: document.getElementById('btn-assign-cancel'),
  btnAssignSave: document.getElementById('btn-assign-save'),

  // Bulk Student Sync / Import & Assign All Controls
  btnAdminOpenStudentSync: document.getElementById('btn-admin-open-student-sync'),
  btnAdminOpenStudentSyncMaster: document.getElementById('btn-admin-open-student-sync-master'),
  btnAdminAssignAllStudents: document.getElementById('btn-admin-assign-all-students'),
  btnAdminAssignAllStudentsMaster: document.getElementById('btn-admin-assign-all-students-master'),
  studentSyncModal: document.getElementById('student-sync-modal'),
  studentSyncError: document.getElementById('student-sync-error'),
  studentSyncErrorText: document.getElementById('student-sync-error-text'),
  syncPanelSupabase: document.getElementById('sync-panel-supabase'),
  syncPanelCsv: document.getElementById('sync-panel-csv'),
  syncSupabaseEmail: document.getElementById('sync-supabase-email'),
  syncSupabasePassword: document.getElementById('sync-supabase-password'),
  syncCsvFile: document.getElementById('sync-csv-file'),
  syncCsvText: document.getElementById('sync-csv-text'),
  syncAssignAllCheckbox: document.getElementById('sync-assign-all-checkbox'),
  btnSyncClose: document.getElementById('btn-sync-close'),
  btnSyncCancel: document.getElementById('btn-sync-cancel'),
  btnSyncSubmit: document.getElementById('btn-sync-submit'),

  // Edit Faculty Name Modal
  editFacultyModal: document.getElementById('edit-faculty-modal'),
  editFacError: document.getElementById('edit-fac-error'),
  editFacErrorText: document.getElementById('edit-fac-error-text'),
  editFacNameInput: document.getElementById('edit-fac-name-input'),
  btnEditFacClose: document.getElementById('btn-edit-fac-close'),
  btnEditFacCancel: document.getElementById('btn-edit-fac-cancel'),
  btnEditFacSave: document.getElementById('btn-edit-fac-save'),

  // Faculty KPIs & Workspace
  kpiFacultyTotal: document.getElementById('kpi-faculty-total'),
  kpiFacultyEditable: document.getElementById('kpi-faculty-editable'),
  kpiFacultyLocked: document.getElementById('kpi-faculty-locked'),
  kpiFacultyStudents: document.getElementById('kpi-faculty-students'),
  kpiFacultyStudentsSub: document.getElementById('kpi-faculty-students-sub'),

  btnFacultyRefresh: document.getElementById('btn-faculty-refresh'),
  facultyCoursesTbody: document.getElementById('faculty-courses-tbody'),
  facultyCourseWorkspace: document.getElementById('faculty-course-workspace'),
  facultyWsCode: document.getElementById('faculty-ws-code'),
  facultyWsTitle: document.getElementById('faculty-ws-title'),
  facultyWsStatusBadge: document.getElementById('faculty-ws-status-badge'),
  facultyWsMeta: document.getElementById('faculty-ws-meta'),
  facultyWsRegCount: document.getElementById('faculty-ws-reg-count'),
  facultyAssessmentComponent: document.getElementById('faculty-assessment-component'),
  facultyExamTerm: document.getElementById('faculty-exam-term'),
  facultyValidationAlert: document.getElementById('faculty-validation-alert'),
  facultyValidationText: document.getElementById('faculty-validation-text'),
  facultyRemarksAlert: document.getElementById('faculty-remarks-alert'),
  facultyRemarksText: document.getElementById('faculty-remarks-text'),
  facultyLockedAlert: document.getElementById('faculty-locked-alert'),
  facultyLockedText: document.getElementById('faculty-locked-text'),
  facultyMarksTbody: document.getElementById('faculty-marks-tbody'),
  facultyWsActions: document.getElementById('faculty-ws-actions'),
  facultyWsFooterNote: document.getElementById('faculty-ws-footer-note'),
  btnFacultySaveDraft: document.getElementById('btn-faculty-save-draft'),
  btnFacultySubmitHod: document.getElementById('btn-faculty-submit-hod'),

  // HOD KPIs & Workspace
  kpiHodVisible: document.getElementById('kpi-hod-visible'),
  kpiHodFilterLabel: document.getElementById('kpi-hod-filter-label'),
  kpiHodPending: document.getElementById('kpi-hod-pending'),
  kpiHodApproved: document.getElementById('kpi-hod-approved'),
  kpiHodAvg: document.getElementById('kpi-hod-avg'),

  btnHodRefresh: document.getElementById('btn-hod-refresh'),
  hodCoursesTbody: document.getElementById('hod-courses-tbody'),
  hodCourseWorkspace: document.getElementById('hod-course-workspace'),
  hodWsCode: document.getElementById('hod-ws-code'),
  hodWsTitle: document.getElementById('hod-ws-title'),
  hodWsStatusBadge: document.getElementById('hod-ws-status-badge'),
  hodWsMeta: document.getElementById('hod-ws-meta'),
  hodWsCount: document.getElementById('hod-ws-count'),
  hodWsAvg: document.getElementById('hod-ws-avg'),
  hodWsRemarksBanner: document.getElementById('hod-ws-remarks-banner'),
  hodWsRemarksText: document.getElementById('hod-ws-remarks-text'),
  hodMarksTbody: document.getElementById('hod-marks-tbody'),
  hodWsActions: document.getElementById('hod-ws-actions'),
  btnHodReturn: document.getElementById('btn-hod-return'),
  btnHodApprove: document.getElementById('btn-hod-approve'),

  // Student KPIs & Statement
  kpiStudentCourses: document.getElementById('kpi-student-courses'),
  kpiStudentCredits: document.getElementById('kpi-student-credits'),
  kpiStudentEarned: document.getElementById('kpi-student-earned'),
  kpiStudentSgpa: document.getElementById('kpi-student-sgpa'),

  btnStudentRefresh: document.getElementById('btn-student-refresh'),
  btnStudentDownloadCsv: document.getElementById('btn-student-download-csv'),
  btnStudentDownloadPdf: document.getElementById('btn-student-download-pdf'),
  btnStudentPrint: document.getElementById('btn-student-print'),
  studentProfileName: document.getElementById('student-profile-name'),
  studentProfileRegno: document.getElementById('student-profile-regno'),
  studentProfileProgramme: document.getElementById('student-profile-programme'),
  studentProfileBatch: document.getElementById('student-profile-batch'),
  studentResultsTbody: document.getElementById('student-results-tbody'),
  studentTotalCourses: document.getElementById('student-total-courses'),
  studentTotalCredits: document.getElementById('student-total-credits'),
  studentEarnedCredits: document.getElementById('student-earned-credits'),
  studentSgpa: document.getElementById('student-sgpa'),
  studentPrintDate: document.getElementById('student-print-date'),

  // Confirm Modal
  confirmModal: document.getElementById('confirm-modal'),
  confirmModalTitle: document.getElementById('confirm-modal-title'),
  confirmModalMessage: document.getElementById('confirm-modal-message'),
  confirmRemarksWrap: document.getElementById('confirm-remarks-wrap'),
  confirmRemarksInput: document.getElementById('confirm-remarks-input'),
  confirmRemarksError: document.getElementById('confirm-remarks-error'),
  btnConfirmClose: document.getElementById('btn-confirm-close'),
  btnConfirmCancel: document.getElementById('btn-confirm-cancel'),
  btnConfirmOk: document.getElementById('btn-confirm-ok'),
};

// ============================================================================
// UTILITY HELPERS
// ============================================================================
function escapeHtml(value) {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function fmtScore(val, decimals = 2) {
  if (val === null || val === undefined || val === '') return '--';
  const num = Number(val);
  if (Number.isNaN(num)) return '--';
  return num.toFixed(decimals);
}

function fmtDate(iso) {
  if (!iso) return '--';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function notProvidedHtml(label = 'Not provided') {
  return `<span class="badge-not-provided">${escapeHtml(label)}</span>`;
}

function facultyNameHtml(name, isUnconfirmed) {
  if (!name) {
    return `<span class="badge-not-provided">Unassigned</span>`;
  }
  const badge = isUnconfirmed
    ? ` <span class="badge-unconfirmed" title="Faculty name spelling is unconfirmed and pending verification">Unconfirmed</span>`
    : '';
  return `<span>${escapeHtml(name)}</span>${badge}`;
}

function statusBadgeHtml(status) {
  const safe = escapeHtml(status || 'draft');
  const label = escapeHtml(STATUS_LABELS[status] || status || 'Draft');
  return `<span class="status-badge status-${safe}">${label}</span>`;
}

function setBadgeElement(badgeEl, status) {
  if (!badgeEl) return;
  badgeEl.className = `status-badge status-${status || 'draft'}`;
  badgeEl.textContent = STATUS_LABELS[status] || status || 'Draft';
}

function showAlert(type, title, message) {
  el.globalAlert.className = `alert alert-${type}`;
  el.globalAlertTitle.textContent = title;
  el.globalAlertMessage.textContent = message;
  el.globalAlertWrap.hidden = false;
}

function clearAlert() {
  el.globalAlertWrap.hidden = true;
}

function showLoginError(message) {
  el.loginErrorText.textContent = message;
  el.loginError.hidden = false;
}

function clearLoginError() {
  el.loginError.hidden = true;
  el.loginErrorText.textContent = '';
}



// ============================================================================
// SAFE THEME STORAGE (UI Preference Only — Never Auth Tokens)
// ============================================================================
const THEME_STORAGE_KEY = 'vvitu_srps_theme';

function safeThemeRead() {
  try {
    return window.localStorage.getItem(THEME_STORAGE_KEY);
  } catch {
    return null;
  }
}

function safeThemeWrite(val) {
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, val);
  } catch {
    // Ignore storage errors in sandboxed iframes
  }
}

function applyTheme(theme) {
  const isDark = theme === 'dark';
  if (isDark) {
    document.documentElement.setAttribute('data-theme', 'dark');
  } else {
    document.documentElement.removeAttribute('data-theme');
  }

  if (el.btnThemeToggle) {
    const label = isDark ? 'Switch to light mode' : 'Switch to dark mode';
    el.btnThemeToggle.setAttribute('aria-pressed', isDark ? 'true' : 'false');
    el.btnThemeToggle.setAttribute('aria-label', label);
    el.btnThemeToggle.setAttribute('title', label);
  }
  if (el.themeIconMoon) el.themeIconMoon.hidden = isDark;
  if (el.themeIconSun) el.themeIconSun.hidden = !isDark;
}

function toggleTheme() {
  const currentIsDark = document.documentElement.getAttribute('data-theme') === 'dark';
  const nextTheme = currentIsDark ? 'light' : 'dark';
  safeThemeWrite(nextTheme);
  applyTheme(nextTheme);
}

// ============================================================================
// ACCESSIBLE CONFIRMATION MODAL
// ============================================================================
let confirmResolver = null;

function openConfirmModal({
  title,
  message,
  confirmLabel = 'Confirm',
  confirmVariant = 'primary',
  requireRemarks = false,
}) {
  el.confirmModalTitle.textContent = title;
  el.confirmModalMessage.textContent = message;
  el.btnConfirmOk.textContent = confirmLabel;
  el.btnConfirmOk.className = `btn btn-${confirmVariant}`;

  el.confirmRemarksWrap.hidden = !requireRemarks;
  el.confirmRemarksInput.value = '';
  el.confirmRemarksError.hidden = true;
  el.confirmModal.hidden = false;

  if (requireRemarks) {
    el.confirmRemarksInput.focus();
  } else {
    el.btnConfirmOk.focus();
  }

  return new Promise((resolve) => {
    confirmResolver = { resolve, requireRemarks };
  });
}

function resolveConfirmModal(confirmed) {
  if (!confirmResolver) return;
  const { resolve, requireRemarks } = confirmResolver;

  if (confirmed && requireRemarks) {
    const remarks = el.confirmRemarksInput.value.trim();
    if (!remarks) {
      el.confirmRemarksError.hidden = false;
      el.confirmRemarksInput.focus();
      return;
    }
    el.confirmModal.hidden = true;
    confirmResolver = null;
    resolve({ confirmed: true, remarks });
    return;
  }

  el.confirmModal.hidden = true;
  confirmResolver = null;
  resolve({ confirmed, remarks: el.confirmRemarksInput.value.trim() });
}

// ============================================================================
// SPA ROUTING, HASH GUARD & HEADER NAVIGATION
// ============================================================================
function hideAllViews() {
  if (el.viewLanding) el.viewLanding.hidden = true;
  el.viewLogin.hidden = true;
  el.viewAdmin.hidden = true;
  el.viewFaculty.hidden = true;
  el.viewHod.hidden = true;
  el.viewStudent.hidden = true;
}

function showPublicView(viewName, prefillEmail = '') {
  state.publicView = viewName === 'login' ? 'login' : 'landing';
  hideAllViews();
  clearAlert();
  clearLoginError();
  renderHeaderForUser();

  if (state.publicView === 'login') {
    el.viewLogin.hidden = false;
    if (prefillEmail) {
      el.loginEmail.value = prefillEmail;
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
    el.loginEmail.focus();
  } else if (el.viewLanding) {
    el.viewLanding.hidden = false;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
}

function renderHeaderForUser() {
  if (!state.user) {
    el.headerUserMeta.hidden = true;
    el.headerUserMeta.textContent = '';
    el.btnSignOut.hidden = true;

    if (state.publicView === 'landing') {
      el.headerNav.innerHTML = `
        <button type="button" class="header-nav-anchor" data-landing-scroll="#landing-overview">Overview</button>
        <button type="button" class="header-nav-anchor" data-landing-scroll="#landing-workflow">Workflow</button>
        <button type="button" class="header-nav-anchor" data-landing-scroll="#landing-portals">Portals</button>
        <button type="button" class="header-nav-anchor" data-landing-scroll="#landing-courses">Courses</button>
      `;
      if (el.btnHeaderLogin) el.btnHeaderLogin.hidden = false;
      if (el.btnHeaderHome) el.btnHeaderHome.hidden = true;
    } else {
      el.headerNav.innerHTML = '';
      if (el.btnHeaderLogin) el.btnHeaderLogin.hidden = true;
      if (el.btnHeaderHome) el.btnHeaderHome.hidden = false;
    }
    return;
  }

  if (el.btnHeaderLogin) el.btnHeaderLogin.hidden = true;
  if (el.btnHeaderHome) el.btnHeaderHome.hidden = true;

  const roleLabels = {
    admin: 'Admin',
    faculty: 'Faculty',
    hod: 'HOD',
    student: 'Student',
  };
  el.headerUserMeta.textContent = `${state.user.full_name} · ${roleLabels[state.user.role] || state.user.role}`;
  el.headerUserMeta.hidden = false;
  el.btnSignOut.hidden = false;

  if (state.user.role === 'admin') {
    el.headerNav.innerHTML = `
      <button type="button" class="header-nav-link ${state.adminTab === 'courses' ? 'active' : ''}" data-header-admin-tab="courses" ${state.adminTab === 'courses' ? 'aria-current="page"' : ''}>Course Management</button>
      <button type="button" class="header-nav-link ${state.adminTab === 'processing' ? 'active' : ''}" data-header-admin-tab="processing" ${state.adminTab === 'processing' ? 'aria-current="page"' : ''}>Marks &amp; Processing</button>
      <button type="button" class="header-nav-link ${state.adminTab === 'master' ? 'active' : ''}" data-header-admin-tab="master" ${state.adminTab === 'master' ? 'aria-current="page"' : ''}>Master Registry</button>
      <button type="button" class="header-nav-link ${state.adminTab === 'audit' ? 'active' : ''}" data-header-admin-tab="audit" ${state.adminTab === 'audit' ? 'aria-current="page"' : ''}>Audit Logs</button>
    `;
  } else if (state.user.role === 'hod') {
    el.headerNav.innerHTML = `
      <button type="button" class="header-nav-link ${state.hodFilter === 'submitted' ? 'active' : ''}" data-header-hod-filter="submitted" ${state.hodFilter === 'submitted' ? 'aria-current="page"' : ''}>Submitted</button>
      <button type="button" class="header-nav-link ${state.hodFilter === 'approved' ? 'active' : ''}" data-header-hod-filter="approved" ${state.hodFilter === 'approved' ? 'aria-current="page"' : ''}>Approved</button>
      <button type="button" class="header-nav-link ${state.hodFilter === 'returned' ? 'active' : ''}" data-header-hod-filter="returned" ${state.hodFilter === 'returned' ? 'aria-current="page"' : ''}>Returned</button>
      <button type="button" class="header-nav-link ${state.hodFilter === 'all' ? 'active' : ''}" data-header-hod-filter="all" ${state.hodFilter === 'all' ? 'aria-current="page"' : ''}>All Courses</button>
    `;
  } else if (state.user.role === 'faculty') {
    el.headerNav.innerHTML = `<button type="button" class="header-nav-link active">My Assigned Courses</button>`;
  } else if (state.user.role === 'student') {
    el.headerNav.innerHTML = `<button type="button" class="header-nav-link active">Result Statement</button>`;
  }
}

async function handleHashRouteChange() {
  if (!state.user) return;
  const hash = window.location.hash || '';
  const role = state.user.role;

  // Direct URL access attempt to a specific course in Faculty workspace:
  // Always goes through backend ownership verification (cannot bypass via URL)
  const facCourseMatch = hash.match(/^#\/faculty\/course\/([^/?#]+)/i);
  if (facCourseMatch) {
    const requestedCourseId = decodeURIComponent(facCourseMatch[1]);
    if (role !== 'faculty') {
      showAlert('error', 'Access Denied', 'Faculty Marks Entry workspace is restricted to assigned faculty accounts.');
      return;
    }
    await selectFacultyCourse(requestedCourseId);
    return;
  }

  // Block non-admins navigating to #/admin/*
  if (/^#\/admin/i.test(hash) && role !== 'admin') {
    showAlert('error', 'Access Denied', 'Administrator privileges are required to access Course Management and Faculty Assignment.');
    window.location.hash = `#/${role}`;
  }
}

async function routeToRoleDashboard() {
  hideAllViews();
  clearAlert();

  if (!state.user) {
    renderHeaderForUser();
    if (state.publicView === 'login' || !el.viewLanding) {
      el.viewLogin.hidden = false;
    } else {
      el.viewLanding.hidden = false;
    }
    return;
  }

  renderHeaderForUser();
  const normalizedRole = String(state.user.role || '').toLowerCase().trim();

  switch (normalizedRole) {
    case 'admin':
      el.viewAdmin.hidden = false;
      await initAdminDashboard();
      break;
    case 'faculty':
      el.viewFaculty.hidden = false;
      await initFacultyDashboard();
      await handleHashRouteChange();
      break;
    case 'hod':
      el.viewHod.hidden = false;
      await initHodDashboard();
      break;
    case 'student':
      el.viewStudent.hidden = false;
      await initStudentPortal();
      break;
    default:
      showAlert('error', 'Unknown Role', `Role "${state.user.role}" is not recognized.`);
      el.viewLogin.hidden = false;
  }
}

// ============================================================================
// AUTHENTICATION HANDLERS
// ============================================================================
async function handleLoginSubmit(event) {
  event.preventDefault();
  clearLoginError();

  const email = el.loginEmail.value.trim();
  const password = el.loginPassword.value;

  if (!email || !password) {
    showLoginError('Please enter both your institutional email address and password.');
    return;
  }

  el.btnLoginSubmit.disabled = true;
  el.btnLoginSubmit.textContent = 'Signing in...';

  try {
    const authResult = await srpsData.signIn(email, password);
    state.session = authResult.session;
    state.user = authResult.user;
    state.facultyProfile = authResult.facultyProfile || null;
    state.studentProfile = authResult.studentProfile || null;
    await routeToRoleDashboard();
  } catch (err) {
    state.session = null;
    state.user = null;
    state.facultyProfile = null;
    state.studentProfile = null;
    showLoginError(err?.message || 'Unable to sign in. Verify your credentials.');
  } finally {
    el.btnLoginSubmit.disabled = false;
    el.btnLoginSubmit.textContent = 'Sign In to SRPS';
  }
}

async function handleSignOut() {
  await srpsData.signOut();
  state.session = null;
  state.user = null;
  state.studentProfile = null;
  state.facultyProfile = null;
  state.adminSelectedCourse = null;
  state.facultySelectedCourse = null;
  state.hodSelectedCourse = null;
  el.loginPassword.value = '';
  if (window.location.hash) {
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }
  clearAlert();
  clearLoginError();
  state.publicView = 'landing';
  await routeToRoleDashboard();
}

// ============================================================================
// 1. ADMIN DASHBOARD — COURSE MANAGEMENT, ASSIGNMENT & SUBMISSION TRACKING
// ============================================================================
async function initAdminDashboard() {
  switchAdminTab(state.adminTab || 'courses');
  await loadAdminCourses();
}

function switchAdminTab(tabName) {
  state.adminTab = tabName;
  renderHeaderForUser();

  el.adminTabCourses.hidden = tabName !== 'courses';
  el.adminTabProcessing.hidden = tabName !== 'processing';
  el.adminTabMaster.hidden = tabName !== 'master';
  el.adminTabAudit.hidden = tabName !== 'audit';

  if (tabName === 'courses') loadAdminCourses();
  if (tabName === 'master') loadAdminMasterData();
  if (tabName === 'audit') loadAdminAuditLogs();
}

function updateAdminKpis() {
  const courses = state.adminCourses || [];
  const totalCount = courses.length;
  const assignedCount = courses.filter((c) => Boolean(c.faculty_id)).length;
  const unassignedCount = totalCount - assignedCount;
  const pendingVerificationCount = courses.filter((c) => c.status === 'submitted').length;

  if (el.kpiAdminTotalCourses) {
    el.kpiAdminTotalCourses.textContent = `${totalCount} ${totalCount === 1 ? 'Course' : 'Courses'}`;
  }
  if (el.kpiAdminAssignedFaculty) {
    el.kpiAdminAssignedFaculty.textContent = `${assignedCount} Assigned`;
  }
  if (el.kpiAdminUnassignedCourses) {
    el.kpiAdminUnassignedCourses.textContent = `${unassignedCount} Unassigned`;
  }
  if (el.kpiAdminPendingVerification) {
    el.kpiAdminPendingVerification.textContent =
      pendingVerificationCount > 0 ? `${pendingVerificationCount} Pending` : 'None';
  }
}

async function loadAdminCourses() {
  el.adminCoursesTbody.innerHTML =
    '<tr><td colspan="9" class="table-empty">Loading actual courses...</td></tr>';
  if (el.adminTrackingTbody) {
    el.adminTrackingTbody.innerHTML =
      '<tr><td colspan="7" class="table-empty">Loading submission tracking...</td></tr>';
  }

  try {
    const [courses, faculty] = await Promise.all([
      srpsData.getCourses(state.user, state.facultyProfile),
      srpsData.getFacultyList().catch(() => []),
    ]);

    state.adminCourses = courses;
    if (faculty.length) {
      state.adminFaculty = faculty;
    }

    updateAdminKpis();
    renderAdminCoursesTable();
    renderAdminSubmissionTracking();
  } catch (err) {
    el.adminCoursesTbody.innerHTML = `<tr><td colspan="9" class="table-empty">Failed to load courses: ${escapeHtml(err.message)}</td></tr>`;
    showAlert('error', 'Courses Load Failed', err.message);
  }
}

function renderAdminCoursesTable() {
  const query = (el.adminCourseSearch?.value || '').trim().toLowerCase();
  const filter = state.adminStatusFilter;

  const filtered = state.adminCourses.filter((course) => {
    if (filter === 'assigned' && !course.faculty_id) return false;
    if (filter === 'unassigned' && course.faculty_id) return false;
    if (
      filter !== 'all' &&
      filter !== 'assigned' &&
      filter !== 'unassigned' &&
      course.status !== filter
    ) {
      return false;
    }

    if (query) {
      const hay = `${course.course_code} ${course.title} ${course.faculty_name || ''}`.toLowerCase();
      if (!hay.includes(query)) return false;
    }
    return true;
  });

  if (!filtered.length) {
    el.adminCoursesTbody.innerHTML =
      '<tr><td colspan="9" class="table-empty">No courses match your current search or filter criteria.</td></tr>';
    return;
  }

  el.adminCoursesTbody.innerHTML = filtered
    .map((course) => {
      const isSelected = state.adminSelectedCourse?.id === course.id;
      const deptCell = course.department ? escapeHtml(course.department) : notProvidedHtml();
      const semCell = course.semester ? escapeHtml(course.semester) : notProvidedHtml();
      const credCell =
        course.credits !== null && course.credits !== undefined
          ? escapeHtml(course.credits)
          : notProvidedHtml();
      const catCell = course.course_category
        ? escapeHtml(course.course_category)
        : notProvidedHtml();

      return `
        <tr class="${isSelected ? 'row-selected' : ''}">
          <td><span class="code-tag mono">${escapeHtml(course.course_code)}</span></td>
          <td><strong>${escapeHtml(course.title)}</strong></td>
          <td>${facultyNameHtml(course.faculty_name, course.is_faculty_unconfirmed)}</td>
          <td>${deptCell}</td>
          <td>${semCell}</td>
          <td class="num">${credCell}</td>
          <td>${catCell}</td>
          <td>${statusBadgeHtml(course.status)}</td>
          <td class="actions-col">
            <div class="actions-inline">
              <button
                type="button"
                class="btn btn-primary btn-sm"
                data-admin-assign-course="${escapeHtml(course.id)}"
              >
                ${course.faculty_id ? 'Change Faculty' : 'Assign Faculty'}
              </button>
              <button
                type="button"
                class="btn btn-secondary btn-sm"
                data-admin-inspect-course="${escapeHtml(course.id)}"
              >
                Inspect
              </button>
            </div>
          </td>
        </tr>
      `;
    })
    .join('');
}

function renderAdminSubmissionTracking() {
  if (!el.adminTrackingTbody) return;
  if (!state.adminCourses.length) {
    el.adminTrackingTbody.innerHTML =
      '<tr><td colspan="7" class="table-empty">No courses available to track.</td></tr>';
    return;
  }

  el.adminTrackingTbody.innerHTML = state.adminCourses
    .map((course) => {
      const regCell =
        course.registered_student_count > 0
          ? `<span class="mono">${escapeHtml(course.registered_student_count)}</span>`
          : notProvidedHtml('No registrations');
      const statusCell = course.has_actual_marks_data
        ? statusBadgeHtml(course.status)
        : notProvidedHtml('No submission yet');
      const submittedCell = course.submitted_at
        ? `<span class="mono muted-text">${escapeHtml(fmtDate(course.submitted_at))}</span>`
        : notProvidedHtml('Not submitted');

      return `
        <tr>
          <td><span class="code-tag mono">${escapeHtml(course.course_code)}</span></td>
          <td><strong>${escapeHtml(course.title)}</strong></td>
          <td>${facultyNameHtml(course.faculty_name, course.is_faculty_unconfirmed)}</td>
          <td>${regCell}</td>
          <td>${statusCell}</td>
          <td>${submittedCell}</td>
          <td class="actions-col">
            <button
              type="button"
              class="btn btn-secondary btn-sm"
              data-admin-inspect-course="${escapeHtml(course.id)}"
            >
              View Marks
            </button>
          </td>
        </tr>
      `;
    })
    .join('');
}

// ============================================================================
// ADMIN FACULTY ASSIGNMENT / REASSIGNMENT MODAL
// ============================================================================
async function openAssignFacultyModal(courseId) {
  const course = state.adminCourses.find((c) => c.id === courseId);
  if (!course) return;

  state.assignModalCourse = course;
  el.assignModalError.hidden = true;
  el.assignModalTitle.textContent = `Assign Faculty — ${course.course_code}`;
  el.assignModalSubtitle.textContent = course.title;
  el.assignFacultyRemarks.value = '';

  if (!state.adminFaculty.length) {
    try {
      state.adminFaculty = await srpsData.getFacultyList();
    } catch (err) {
      showAlert('error', 'Faculty Load Failed', err.message);
      return;
    }
  }

  const optionsHtml = [
    `<option value="">— Unassigned —</option>`,
    ...state.adminFaculty.map((f) => {
      const label = f.is_name_unconfirmed
        ? `${f.full_name} [Unconfirmed Spelling]`
        : f.full_name;
      const selected = course.faculty_id === f.id ? 'selected' : '';
      return `<option value="${escapeHtml(f.id)}" ${selected}>${escapeHtml(label)} (${escapeHtml(f.emp_no)})</option>`;
    }),
  ].join('');

  el.assignFacultySelect.innerHTML = optionsHtml;
  el.assignHistoryList.innerHTML = '<p class="muted-text">Loading assignment history...</p>';
  el.assignModal.hidden = false;
  el.assignFacultySelect.focus();

  try {
    const history = await srpsData.getCourseAssignmentHistory(course.id);
    if (!history.length) {
      el.assignHistoryList.innerHTML = '<p class="muted-text">No assignment history recorded yet.</p>';
    } else {
      el.assignHistoryList.innerHTML = history
        .map(
          (item) => `
          <div class="assignment-history-item">
            <div>
              <strong>${escapeHtml(item.previous_faculty_name || 'Initial')}</strong>
              &rarr;
              <strong>${escapeHtml(item.faculty_name || 'Unassigned')}</strong>
            </div>
            ${item.remarks ? `<div class="muted-text" style="margin-top:2px;">${escapeHtml(item.remarks)}</div>` : ''}
            <div class="assignment-history-meta">
              <span>By: ${escapeHtml(item.assigned_by_name || item.assigned_by || 'Admin')}</span>
              <span class="mono">${escapeHtml(fmtDate(item.assigned_at))}</span>
            </div>
          </div>
        `
        )
        .join('');
    }
  } catch (err) {
    el.assignHistoryList.innerHTML = `<p class="muted-text">Unable to load history: ${escapeHtml(err.message)}</p>`;
  }
}

function closeAssignFacultyModal() {
  el.assignModal.hidden = true;
  state.assignModalCourse = null;
}

async function handleSaveFacultyAssignment() {
  const course = state.assignModalCourse;
  if (!course) return;

  el.assignModalError.hidden = true;
  const newFacultyId = el.assignFacultySelect.value || null;
  const remarks = el.assignFacultyRemarks.value.trim();

  if (newFacultyId === (course.faculty_id || null)) {
    el.assignModalErrorText.textContent =
      'Please select a different faculty member or choose Unassigned before saving.';
    el.assignModalError.hidden = false;
    return;
  }

  el.btnAssignSave.disabled = true;
  el.btnAssignSave.textContent = 'Saving...';

  try {
    await srpsData.assignFacultyToCourse(course.id, newFacultyId, remarks);
    const chosenFac = state.adminFaculty.find((f) => f.id === newFacultyId);
    const targetName = chosenFac ? chosenFac.full_name : 'Unassigned';
    closeAssignFacultyModal();
    showAlert(
      'success',
      'Faculty Assignment Updated',
      `${course.course_code} is now assigned to ${targetName}. Responsible administrator and timestamp have been recorded in Audit Logs.`
    );
    await loadAdminCourses();
  } catch (err) {
    el.assignModalErrorText.textContent = err?.message || 'Failed to update faculty assignment.';
    el.assignModalError.hidden = false;
  } finally {
    el.btnAssignSave.disabled = false;
    el.btnAssignSave.textContent = 'Save Assignment';
  }
}

// ============================================================================
// ADMIN MARKS INSPECTION & PROCESSING WORKSPACE
// ============================================================================
function buildGradeSummaryText(rows) {
  const graded = (rows || []).filter((r) => r.grade);
  if (!graded.length) return '';
  const passed = graded.filter((r) => r.grade !== 'F').length;
  const failed = graded.length - passed;
  const counts = {};
  graded.forEach((r) => {
    counts[r.grade] = (counts[r.grade] || 0) + 1;
  });
  const order = ['O', 'A+', 'A', 'B+', 'B', 'C', 'P', 'F'];
  const dist = order
    .filter((g) => counts[g])
    .map((g) => `${g}: ${counts[g]}`)
    .join(' · ');
  return `Pass: ${passed}/${graded.length} · Fail: ${failed} (${dist})`;
}

function updateAdminProcessingNotice(course, rows) {
  el.adminWsNotice.hidden = false;
  if (!rows.length) {
    el.adminWsNotice.className = 'alert alert-info';
    el.adminWsNoticeTitle.textContent = 'Examination Regulations & Registrations:';
    el.adminWsNoticeText.textContent =
      'No registered students exist for this course yet.';
    return;
  }

  const gradeSummary = buildGradeSummaryText(rows);
  if (course.status === 'published') {
    el.adminWsNotice.className = 'alert alert-success';
    el.adminWsNoticeTitle.textContent = 'Results Published (Locked):';
    el.adminWsNoticeText.textContent = `${EXAM_REGULATIONS.summary}${gradeSummary ? ` — ${gradeSummary}` : ''}`;
  } else if (course.status === 'approved' || course.status === 'processed') {
    el.adminWsNotice.className = 'alert alert-info';
    el.adminWsNoticeTitle.textContent = 'Active VVITU Common Regulations:';
    el.adminWsNoticeText.textContent = `${EXAM_REGULATIONS.summary}${gradeSummary ? ` — ${gradeSummary}` : ''}`;
  } else {
    el.adminWsNotice.className = 'alert alert-warning';
    el.adminWsNoticeTitle.textContent = 'Awaiting HOD Verification:';
    el.adminWsNoticeText.textContent = `Course status is "${STATUS_LABELS[course.status] || course.status}". External marks can be entered and published once HOD approves internal marks.`;
  }
}

function renderAdminProcessingTable(course, rows) {
  const canEditExternal = course.status === 'approved' || course.status === 'processed';

  el.adminMarksTbody.innerHTML = rows
    .map((reg, idx) => {
      const internalDisplay =
        reg.internal !== null && reg.internal !== undefined
          ? fmtScore(reg.internal)
          : notProvidedHtml('No entry');
      const extRawVal =
        reg.external_raw !== null && reg.external_raw !== undefined ? reg.external_raw : '';
      const extScaledDisplay =
        reg.external_scaled !== null && reg.external_scaled !== undefined
          ? fmtScore(reg.external_scaled)
          : '--';
      const totalDisplay =
        reg.total !== null && reg.total !== undefined ? fmtScore(reg.total) : '--';
      const gradeHtml = reg.grade
        ? `<span class="${reg.grade === 'F' ? 'grade-pill grade-fail' : 'grade-pill'}">${escapeHtml(reg.grade)}</span>`
        : '<span class="muted-text">--</span>';

      return `
        <tr data-admin-row-idx="${idx}">
          <td class="mono">${escapeHtml(reg.reg_no)}</td>
          <td><strong>${escapeHtml(reg.full_name)}</strong></td>
          <td class="num mono">${internalDisplay}</td>
          <td class="center">
            <input
              type="number"
              class="mark-input admin-ext-input"
              data-idx="${idx}"
              min="0"
              max="100"
              step="1"
              placeholder="0–100"
              value="${escapeHtml(extRawVal)}"
              ${canEditExternal ? '' : 'disabled'}
              aria-label="External raw marks (0 to 100) for ${escapeHtml(reg.reg_no)}"
            />
          </td>
          <td class="num mono" data-cell="ext-scaled">${extScaledDisplay}</td>
          <td class="num mono calc-col" data-cell="total">${totalDisplay}</td>
          <td class="center" data-cell="grade">${gradeHtml}</td>
        </tr>
      `;
    })
    .join('');

  if (el.btnAdminSaveExternal) el.btnAdminSaveExternal.disabled = !canEditExternal;
  if (el.btnAdminCalculate) el.btnAdminCalculate.disabled = !canEditExternal;
  if (el.btnAdminPublish) el.btnAdminPublish.disabled = !canEditExternal;
}

function recalculateAdminLivePreview() {
  const ws = state.adminWorkspaceData;
  const course = state.adminSelectedCourse;
  if (!ws || !course || !Array.isArray(ws.registrations)) return;

  const inputs = Array.from(el.adminMarksTbody.querySelectorAll('.admin-ext-input'));
  inputs.forEach((input) => {
    const idx = Number(input.dataset.idx);
    const reg = ws.registrations[idx];
    if (!reg) return;
    const raw = input.value.trim();
    if (raw === '') {
      reg.external_raw = null;
      input.classList.remove('input-invalid');
      return;
    }
    const num = Number(raw);
    if (!Number.isFinite(num) || num < 0 || num > 100) {
      input.classList.add('input-invalid');
      reg.external_raw = null;
    } else {
      input.classList.remove('input-invalid');
      reg.external_raw = Math.round(num * 100) / 100;
    }
  });

  const computed = computeCohortResults(ws.registrations);
  ws.registrations = computed.rows;
  ws.cohort_mean = computed.cohort_mean;
  ws.cohort_sd = computed.cohort_sd;

  el.adminWsMean.textContent = fmtScore(computed.cohort_mean);
  el.adminWsSd.textContent = fmtScore(computed.cohort_sd);
  updateAdminProcessingNotice(course, computed.rows);

  computed.rows.forEach((reg, idx) => {
    const tr = el.adminMarksTbody.querySelector(`tr[data-admin-row-idx="${idx}"]`);
    if (!tr) return;
    const scaledCell = tr.querySelector('[data-cell="ext-scaled"]');
    const totalCell = tr.querySelector('[data-cell="total"]');
    const gradeCell = tr.querySelector('[data-cell="grade"]');
    if (scaledCell) {
      scaledCell.textContent =
        reg.external_scaled !== null && reg.external_scaled !== undefined
          ? fmtScore(reg.external_scaled)
          : '--';
    }
    if (totalCell) {
      totalCell.textContent =
        reg.total !== null && reg.total !== undefined ? fmtScore(reg.total) : '--';
    }
    if (gradeCell) {
      gradeCell.innerHTML = reg.grade
        ? `<span class="${reg.grade === 'F' ? 'grade-pill grade-fail' : 'grade-pill'}">${escapeHtml(reg.grade)}</span>`
        : '<span class="muted-text">--</span>';
    }
  });
}

function collectAdminExternalPayload(requireAllFilled = false) {
  const ws = state.adminWorkspaceData;
  const course = state.adminSelectedCourse;
  if (!ws || !course) return { valid: false, error: 'No course selected.' };

  recalculateAdminLivePreview();
  const inputs = Array.from(el.adminMarksTbody.querySelectorAll('.admin-ext-input'));
  let hasError = false;
  let errorMsg = '';

  const entries = [];
  inputs.forEach((input) => {
    const idx = Number(input.dataset.idx);
    const reg = ws.registrations[idx];
    if (!reg) return;
    const raw = input.value.trim();

    if (requireAllFilled && raw === '') {
      input.classList.add('input-invalid');
      hasError = true;
      errorMsg = 'Please enter External Raw marks (0–100) for all registered students before proceeding.';
      return;
    }

    if (raw === '') {
      entries.push({
        registration_id: reg.registration_id,
        student_id: reg.student_id,
        external_raw: null,
      });
      return;
    }

    const num = Number(raw);
    if (!Number.isFinite(num) || num < 0 || num > 100) {
      input.classList.add('input-invalid');
      hasError = true;
      errorMsg = 'External Raw marks must be a valid number between 0 and 100.';
      return;
    }

    entries.push({
      registration_id: reg.registration_id,
      student_id: reg.student_id,
      external_raw: Math.round(num * 100) / 100,
    });
  });

  if (hasError) {
    return { valid: false, error: errorMsg };
  }

  return {
    valid: true,
    payload: {
      entries,
      faculty_id: course.faculty_id || null,
      cohort_mean: ws.cohort_mean,
      cohort_sd: ws.cohort_sd,
      processed_at: course.processed_at || null,
    },
  };
}

async function handleAdminSaveExternal() {
  const course = state.adminSelectedCourse;
  if (!course) return;
  const result = collectAdminExternalPayload(false);
  if (!result.valid) {
    showAlert('error', 'Validation Error', result.error);
    return;
  }

  el.btnAdminSaveExternal.disabled = true;
  el.btnAdminSaveExternal.textContent = 'Saving...';
  try {
    await srpsData.saveExternalMarks(course.id, result.payload);
    showAlert(
      'success',
      'External Marks Saved',
      `Saved External Raw marks for ${course.course_code} (Mean: ${fmtScore(result.payload.cohort_mean)}, SD: ${fmtScore(result.payload.cohort_sd)}).`
    );
    await inspectAdminCourse(course.id);
  } catch (err) {
    showAlert('error', 'Save Failed', err?.message || 'Could not save external marks.');
  } finally {
    el.btnAdminSaveExternal.disabled = false;
    el.btnAdminSaveExternal.textContent = 'Save External Marks';
  }
}

async function handleAdminCalculate() {
  const course = state.adminSelectedCourse;
  if (!course) return;
  const result = collectAdminExternalPayload(true);
  if (!result.valid) {
    showAlert('error', 'Validation Error', result.error);
    return;
  }

  el.btnAdminCalculate.disabled = true;
  el.btnAdminCalculate.textContent = 'Calculating...';
  try {
    await srpsData.calculateCourseResults(course.id, result.payload);
    showAlert(
      'success',
      'Results Calculated',
      `${course.course_code} results calculated using VVITU 60:40 relative grading (Cohort Mean: ${fmtScore(result.payload.cohort_mean)}, SD: ${fmtScore(result.payload.cohort_sd)}).`
    );
    await loadAdminCourses();
    await inspectAdminCourse(course.id);
  } catch (err) {
    showAlert('error', 'Calculation Failed', err?.message || 'Could not calculate results.');
  } finally {
    el.btnAdminCalculate.disabled = false;
    el.btnAdminCalculate.textContent = 'Calculate Results';
  }
}

async function handleAdminPublish() {
  const course = state.adminSelectedCourse;
  if (!course) return;
  const result = collectAdminExternalPayload(true);
  if (!result.valid) {
    showAlert('error', 'Validation Error', result.error);
    return;
  }

  const { confirmed } = await openConfirmModal({
    title: 'Publish Official Course Results',
    message: `Publish finalized marks and relative grades for ${course.course_code} (${course.title})? Published grades will immediately appear in the Student Academic Portal and lock external marks from editing.`,
    confirmLabel: 'Publish Results',
    confirmVariant: 'success',
  });
  if (!confirmed) return;

  el.btnAdminPublish.disabled = true;
  el.btnAdminPublish.textContent = 'Publishing...';
  try {
    await srpsData.publishCourseResults(course.id, result.payload);
    showAlert(
      'success',
      'Results Published',
      `${course.course_code} results are now officially published and visible in the Student Academic Portal.`
    );
    await loadAdminCourses();
    await inspectAdminCourse(course.id);
  } catch (err) {
    showAlert('error', 'Publish Failed', err?.message || 'Could not publish results.');
  } finally {
    el.btnAdminPublish.disabled = false;
    el.btnAdminPublish.textContent = 'Publish Results';
  }
}

async function inspectAdminCourse(courseId) {
  switchAdminTab('processing');
  el.adminMarksTbody.innerHTML =
    '<tr><td colspan="7" class="table-empty">Loading course marks and registrations...</td></tr>';

  try {
    const ws = await srpsData.getCourseMarksWorkspace(courseId);
    const course = ws.course;
    state.adminSelectedCourse = course;
    state.adminWorkspaceData = ws;

    el.adminWsCode.textContent = course.course_code;
    el.adminWsTitle.textContent = course.title;
    setBadgeElement(el.adminWsStatusBadge, course.status);
    el.adminWsStatusBadge.hidden = false;

    const deptLabel = course.department || 'Not provided';
    const credLabel =
      course.credits !== null && course.credits !== undefined ? course.credits : 'Not provided';
    const facLabel = course.faculty_name
      ? `${course.faculty_name}${course.is_faculty_unconfirmed ? ' (Unconfirmed)' : ''}`
      : 'Unassigned';

    el.adminWsMeta.textContent = `Faculty: ${facLabel} · Department: ${deptLabel} · Credits: ${credLabel}`;
    el.adminWsCount.textContent = String(ws.registrations.length);
    el.adminWsMean.textContent = fmtScore(ws.cohort_mean ?? course.cohort_mean);
    el.adminWsSd.textContent = fmtScore(ws.cohort_sd ?? course.cohort_sd);

    updateAdminProcessingNotice(course, ws.registrations);
    el.adminWsActions.hidden = ws.registrations.length === 0;

    if (!ws.registrations.length) {
      el.adminMarksTbody.innerHTML = `
        <tr>
          <td colspan="7">
            <div class="empty-state-box">
              <strong>No Registered Students for ${escapeHtml(course.course_code)}</strong>
              <span>Student course registrations and marks have not been imported yet. No placeholder students are generated.</span>
            </div>
          </td>
        </tr>
      `;
      return;
    }

    renderAdminProcessingTable(course, ws.registrations);
  } catch (err) {
    el.adminMarksTbody.innerHTML = `<tr><td colspan="7" class="table-empty">Error loading course: ${escapeHtml(err.message)}</td></tr>`;
    showAlert('error', 'Inspect Course Failed', err.message);
  }
}

// ============================================================================
// ADMIN MASTER REGISTRY & AUDIT LOGS
// ============================================================================
async function loadAdminMasterData() {
  el.adminStudentsTbody.innerHTML =
    '<tr><td colspan="6" class="table-empty">Loading student records...</td></tr>';
  el.adminFacultyTbody.innerHTML =
    '<tr><td colspan="4" class="table-empty">Loading faculty roster...</td></tr>';

  try {
    const [students, faculty] = await Promise.all([
      srpsData.getStudentsList(),
      srpsData.getFacultyList(),
    ]);
    state.adminStudents = students;
    state.adminFaculty = faculty;
    renderAdminStudentsTable();
    renderAdminFacultyTable();
  } catch (err) {
    showAlert('error', 'Master Registry Error', err.message || 'Failed to fetch master data.');
  }
}

function renderAdminStudentsTable() {
  const q = (el.adminStudentSearch?.value || '').trim().toLowerCase();
  const filtered = q
    ? state.adminStudents.filter((s) =>
        `${s.reg_no} ${s.full_name} ${s.programme || ''} ${s.semester || ''} ${s.batch_year || ''} ${s.email || ''}`
          .toLowerCase()
          .includes(q)
      )
    : state.adminStudents;

  el.adminStudentsCount.textContent =
    state.adminStudents.length === 0
      ? 'No actual student records imported yet'
      : `Showing ${filtered.length} of ${state.adminStudents.length} students`;

  if (!filtered.length) {
    el.adminStudentsTbody.innerHTML = `
      <tr>
        <td colspan="6">
          <div class="empty-state-box">
            <strong>No Student Records Available</strong>
            <span>Actual student enrollment rosters have not been provided yet. No dummy students are displayed.</span>
          </div>
        </td>
      </tr>
    `;
    return;
  }

  el.adminStudentsTbody.innerHTML = filtered
    .map(
      (s) => `
      <tr>
        <td class="mono">${escapeHtml(s.reg_no)}</td>
        <td><strong>${escapeHtml(s.full_name)}</strong></td>
        <td>${s.programme ? escapeHtml(s.programme) : notProvidedHtml()}</td>
        <td class="num">${s.semester ? escapeHtml(s.semester) : notProvidedHtml()}</td>
        <td class="num">${s.batch_year ? escapeHtml(s.batch_year) : notProvidedHtml()}</td>
        <td class="muted-text">${s.email ? escapeHtml(s.email) : notProvidedHtml()}</td>
      </tr>
    `
    )
    .join('');
}

function renderAdminFacultyTable() {
  const q = (el.adminFacultySearch?.value || '').trim().toLowerCase();
  const filtered = q
    ? state.adminFaculty.filter((f) =>
        `${f.emp_no} ${f.full_name} ${f.department || ''} ${f.email || ''}`
          .toLowerCase()
          .includes(q)
      )
    : state.adminFaculty;

  el.adminFacultyCount.textContent = `Showing ${filtered.length} of ${state.adminFaculty.length} actual faculty members`;

  if (!filtered.length) {
    el.adminFacultyTbody.innerHTML =
      '<tr><td colspan="5" class="table-empty">No faculty members match your search query.</td></tr>';
    return;
  }

  el.adminFacultyTbody.innerHTML = filtered
    .map(
      (f) => `
      <tr>
        <td class="mono">${escapeHtml(f.emp_no)}</td>
        <td><strong>${facultyNameHtml(f.full_name, f.is_name_unconfirmed)}</strong></td>
        <td>${f.department ? escapeHtml(f.department) : notProvidedHtml()}</td>
        <td class="muted-text">${f.email ? escapeHtml(f.email) : notProvidedHtml()}</td>
        <td class="actions-col">
          <button
            type="button"
            class="btn btn-secondary btn-sm"
            data-admin-edit-faculty="${escapeHtml(f.id)}"
          >
            Edit Name
          </button>
        </td>
      </tr>
    `
    )
    .join('');
}

// ============================================================================
// ADMIN STUDENT SYNC / CSV IMPORT, BULK COURSE ASSIGNMENT & FACULTY EDIT
// ============================================================================
function setSyncTab(tab) {
  state.syncTab = tab === 'csv' ? 'csv' : 'supabase';
  document.querySelectorAll('[data-sync-tab]').forEach((btn) => {
    const active = btn.dataset.syncTab === state.syncTab;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', active ? 'true' : 'false');
  });
  if (el.syncPanelSupabase) el.syncPanelSupabase.hidden = state.syncTab !== 'supabase';
  if (el.syncPanelCsv) el.syncPanelCsv.hidden = state.syncTab !== 'csv';
  if (el.btnSyncSubmit) {
    el.btnSyncSubmit.textContent =
      state.syncTab === 'supabase' ? 'Pull & Assign All Students' : 'Import & Assign Students';
  }
  if (el.studentSyncError) el.studentSyncError.hidden = true;
}

function openStudentSyncModal() {
  if (!el.studentSyncModal) return;
  if (el.studentSyncError) el.studentSyncError.hidden = true;
  if (el.syncSupabasePassword) el.syncSupabasePassword.value = '';
  setSyncTab(state.syncTab || 'supabase');
  el.studentSyncModal.hidden = false;
}

function closeStudentSyncModal() {
  if (!el.studentSyncModal) return;
  el.studentSyncModal.hidden = true;
  if (el.syncSupabasePassword) el.syncSupabasePassword.value = '';
}

function parseRosterCsvText(rawText) {
  const lines = String(rawText || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (!lines.length) return [];

  const delimiter = lines[0].includes('\t') ? '\t' : ',';
  const splitLine = (line) =>
    line
      .split(delimiter)
      .map((cell) => cell.trim().replace(/^"(.*)"$/, '$1').trim());

  const firstCells = splitLine(lines[0]).map((c) => c.toLowerCase());
  const hasHeader =
    firstCells.some((c) => ['reg_no', 'regno', 'roll_no', 'roll', 'registration_no'].includes(c)) ||
    firstCells.some((c) => ['full_name', 'name', 'student_name'].includes(c));

  const headerMap = {};
  if (hasHeader) {
    firstCells.forEach((h, idx) => {
      headerMap[h] = idx;
    });
  }

  const pick = (cells, keys, fallbackIdx) => {
    for (const k of keys) {
      if (headerMap[k] !== undefined && cells[headerMap[k]] !== undefined) {
        return cells[headerMap[k]];
      }
    }
    return fallbackIdx !== undefined ? cells[fallbackIdx] || '' : '';
  };

  const startIdx = hasHeader ? 1 : 0;
  const rows = [];
  for (let i = startIdx; i < lines.length; i += 1) {
    const cells = splitLine(lines[i]);
    const regNo = pick(cells, ['reg_no', 'regno', 'roll_no', 'roll', 'registration_no'], 0);
    const fullName = pick(cells, ['full_name', 'name', 'student_name'], 1);
    if (!regNo || !fullName) continue;
    rows.push({
      reg_no: regNo,
      full_name: fullName,
      email: pick(cells, ['email', 'mail'], 2) || null,
      programme: pick(cells, ['programme', 'program', 'branch', 'department'], 3) || null,
      semester: pick(cells, ['semester', 'sem'], 4) || null,
      batch_year: pick(cells, ['batch_year', 'batch', 'year'], 5) || null,
    });
  }
  return rows;
}

async function handleStudentSyncSubmit() {
  if (!el.studentSyncError || !el.btnSyncSubmit) return;
  el.studentSyncError.hidden = true;
  const assignAll = el.syncAssignAllCheckbox ? el.syncAssignAllCheckbox.checked : true;

  el.btnSyncSubmit.disabled = true;
  const prevLabel = el.btnSyncSubmit.textContent;
  el.btnSyncSubmit.textContent = state.syncTab === 'supabase' ? 'Syncing from Supabase...' : 'Importing Roster...';

  try {
    let result;
    if (state.syncTab === 'supabase') {
      const email = (el.syncSupabaseEmail?.value || '').trim();
      const password = el.syncSupabasePassword?.value || '';
      if (!email || !password) {
        throw new Error('Enter your Supabase Admin email and password to pull student records from public.students.');
      }
      result = await srpsData.pullStudentsFromSupabase(email, password, assignAll);
    } else {
      const parsed = parseRosterCsvText(el.syncCsvText?.value || '');
      if (!parsed.length) {
        throw new Error('No valid student rows detected. Provide at least reg_no and full_name per line.');
      }
      result = await srpsData.importStudents(parsed, assignAll, 'csv_import');
    }

    closeStudentSyncModal();
    await Promise.all([loadAdminCourses(), loadAdminMasterData()]);

    const totalStudents = result?.total_students ?? state.adminStudents.length;
    const totalRegs = result?.assignment?.total_registrations ?? result?.newly_assigned_count ?? 0;
    showAlert(
      'success',
      'Students Loaded & Assigned',
      assignAll
        ? `Loaded ${totalStudents} actual student(s) and registered them across all 9 courses (${totalRegs} total course registrations).`
        : `Loaded ${totalStudents} actual student(s) into Master Registry.`
    );
  } catch (err) {
    el.studentSyncErrorText.textContent = err?.message || 'Failed to import/sync students.';
    el.studentSyncError.hidden = false;
  } finally {
    el.btnSyncSubmit.disabled = false;
    el.btnSyncSubmit.textContent = prevLabel;
  }
}

async function handleAssignAllStudentsToAllCourses() {
  try {
    const res = await srpsData.assignAllStudentsToAllCourses();
    await Promise.all([loadAdminCourses(), loadAdminMasterData()]);
    showAlert(
      'success',
      'Students Assigned to All Courses',
      `Assigned ${res.student_count ?? state.adminStudents.length} student(s) across ${res.course_count ?? state.adminCourses.length} courses (${res.newly_assigned_count ?? 0} new registrations created).`
    );
  } catch (err) {
    if (String(err?.message || '').includes('No actual student records')) {
      openStudentSyncModal();
      showAlert('warning', 'Load Student Roster First', err.message);
      return;
    }
    showAlert('error', 'Bulk Assignment Failed', err?.message || 'Could not assign students to courses.');
  }
}

function openEditFacultyModal(facultyId) {
  const fac = state.adminFaculty.find((f) => f.id === facultyId);
  if (!fac || !el.editFacultyModal) return;
  state.editFacultyTarget = fac;
  el.editFacNameInput.value = fac.full_name || '';
  el.editFacError.hidden = true;
  el.editFacultyModal.hidden = false;
  el.editFacNameInput.focus();
}

function closeEditFacultyModal() {
  if (!el.editFacultyModal) return;
  el.editFacultyModal.hidden = true;
  state.editFacultyTarget = null;
}

async function handleSaveFacultyName() {
  const fac = state.editFacultyTarget;
  if (!fac) return;
  const updatedName = (el.editFacNameInput?.value || '').trim();
  if (!updatedName) {
    el.editFacErrorText.textContent = 'Please enter a valid faculty name.';
    el.editFacError.hidden = false;
    return;
  }

  el.btnEditFacSave.disabled = true;
  el.btnEditFacSave.textContent = 'Saving...';
  try {
    await srpsData.updateFacultyProfile(fac.id, {
      full_name: updatedName,
      is_name_unconfirmed: false,
    });
    closeEditFacultyModal();
    await Promise.all([loadAdminCourses(), loadAdminMasterData()]);
    showAlert('success', 'Faculty Confirmed & Updated', `Updated faculty profile to "${updatedName}".`);
  } catch (err) {
    el.editFacErrorText.textContent = err?.message || 'Could not update faculty name.';
    el.editFacError.hidden = false;
  } finally {
    el.btnEditFacSave.disabled = false;
    el.btnEditFacSave.textContent = 'Save Name';
  }
}

async function loadAdminAuditLogs() {
  el.adminAuditTbody.innerHTML =
    '<tr><td colspan="6" class="table-empty">Loading audit logs...</td></tr>';

  try {
    state.adminAuditLogs = await srpsData.getAuditLogs();
    renderAdminAuditTable();
  } catch (err) {
    el.adminAuditTbody.innerHTML = `<tr><td colspan="6" class="table-empty">Failed to load audit logs: ${escapeHtml(err.message)}</td></tr>`;
    showAlert('error', 'Audit Logs Error', err.message);
  }
}

function formatAuditDetails(details) {
  if (details === null || details === undefined) return '--';
  if (typeof details === 'string') return details;
  try {
    return JSON.stringify(details);
  } catch {
    return String(details);
  }
}

function renderAdminAuditTable() {
  const q = (el.adminAuditSearch?.value || '').trim().toLowerCase();
  const rows = state.adminAuditLogs.filter((log) => {
    if (!q) return true;
    const detailStr = formatAuditDetails(log.details);
    return `${log.action} ${log.entity} ${log.entity_id} ${log.actor_name || ''} ${log.actor_role || ''} ${detailStr}`
      .toLowerCase()
      .includes(q);
  });

  if (!rows.length) {
    el.adminAuditTbody.innerHTML =
      '<tr><td colspan="6" class="table-empty">No audit records found.</td></tr>';
    return;
  }

  el.adminAuditTbody.innerHTML = rows
    .map(
      (log) => `
      <tr>
        <td class="mono">${escapeHtml(fmtDate(log.created_at))}</td>
        <td>${escapeHtml(log.actor_name || log.actor_id || 'System')} <span class="muted-text">(${escapeHtml(log.actor_role || 'system')})</span></td>
        <td><strong>${escapeHtml(log.action)}</strong></td>
        <td>${escapeHtml(log.entity || '--')}</td>
        <td class="mono">${escapeHtml(log.entity_id || '--')}</td>
        <td><div class="audit-details">${escapeHtml(formatAuditDetails(log.details))}</div></td>
      </tr>
    `
    )
    .join('');
}

// ============================================================================
// 2. FACULTY DASHBOARD — ASSIGNED COURSES & COURSE-SPECIFIC MARKS ENTRY
// ============================================================================
async function initFacultyDashboard() {
  el.facultyCourseWorkspace.hidden = true;
  await loadFacultyCourses();
}

function updateFacultyKpis() {
  const courses = state.facultyCourses || [];
  const editable = courses.filter((c) => c.status === 'draft' || c.status === 'returned').length;
  const locked = courses.length - editable;
  const totalRegs = courses.reduce((sum, c) => sum + (Number(c.registered_student_count) || 0), 0);

  if (el.kpiFacultyTotal) el.kpiFacultyTotal.textContent = String(courses.length);
  if (el.kpiFacultyEditable) el.kpiFacultyEditable.textContent = String(editable);
  if (el.kpiFacultyLocked) el.kpiFacultyLocked.textContent = String(locked);
  if (el.kpiFacultyStudents) {
    el.kpiFacultyStudents.textContent = totalRegs > 0 ? String(totalRegs) : 'None';
  }
  if (el.kpiFacultyStudentsSub) {
    el.kpiFacultyStudentsSub.textContent =
      totalRegs > 0
        ? 'Actual course registrations'
        : 'No actual registrations imported';
  }
}

async function loadFacultyCourses() {
  el.facultyCoursesTbody.innerHTML =
    '<tr><td colspan="6" class="table-empty">Loading your assigned courses...</td></tr>';

  try {
    const courses = await srpsData.getCourses(state.user, state.facultyProfile);
    state.facultyCourses = courses;
    updateFacultyKpis();
    renderFacultyCoursesTable();

    if (state.facultySelectedCourse) {
      const stillAssigned = state.facultyCourses.find(
        (c) => c.id === state.facultySelectedCourse.id
      );
      if (stillAssigned) {
        await selectFacultyCourse(stillAssigned.id);
      } else {
        state.facultySelectedCourse = null;
        el.facultyCourseWorkspace.hidden = true;
      }
    }
  } catch (err) {
    el.facultyCoursesTbody.innerHTML = `<tr><td colspan="6" class="table-empty">Failed to load assigned courses: ${escapeHtml(err.message)}</td></tr>`;
    showAlert('error', 'Assigned Courses Error', err.message);
  }
}

function renderFacultyCoursesTable() {
  if (!state.facultyCourses.length) {
    el.facultyCoursesTbody.innerHTML = `
      <tr>
        <td colspan="6">
          <div class="empty-state-box">
            <strong>No Courses Assigned</strong>
            <span>No courses are currently assigned to your faculty profile. Contact the administrator for course allocation.</span>
          </div>
        </td>
      </tr>
    `;
    return;
  }

  el.facultyCoursesTbody.innerHTML = state.facultyCourses
    .map((course) => {
      const isSelected = state.facultySelectedCourse?.id === course.id;
      const editable = course.status === 'draft' || course.status === 'returned';
      const studentCountCell =
        course.registered_student_count > 0
          ? `<span class="mono">${escapeHtml(course.registered_student_count)}</span>`
          : notProvidedHtml('No registrations');
      const statusCell = course.has_actual_marks_data
        ? statusBadgeHtml(course.status)
        : notProvidedHtml('No entries yet');

      return `
        <tr class="${isSelected ? 'row-selected' : ''}">
          <td><span class="code-tag mono">${escapeHtml(course.course_code)}</span></td>
          <td><strong>${escapeHtml(course.title)}</strong></td>
          <td>${course.department ? escapeHtml(course.department) : notProvidedHtml()}</td>
          <td class="num">${studentCountCell}</td>
          <td>${statusCell}</td>
          <td class="actions-col">
            <button
              type="button"
              class="btn btn-primary btn-sm"
              data-faculty-select-course="${escapeHtml(course.id)}"
            >
              ${editable ? 'Marks Entry' : 'View Marks'}
            </button>
          </td>
        </tr>
      `;
    })
    .join('');
}

async function selectFacultyCourse(courseIdOrCode) {
  el.facultyValidationAlert.hidden = true;
  el.facultyRemarksAlert.hidden = true;
  el.facultyLockedAlert.hidden = true;

  try {
    // Always verify authorization against backend before displaying workspace
    const ws = await srpsData.getCourseMarksWorkspace(courseIdOrCode);
    const course = ws.course;

    state.facultySelectedCourse = course;
    state.facultyWorkspaceData = ws;
    renderFacultyCoursesTable();

    el.facultyCourseWorkspace.hidden = false;
    el.facultyWsCode.textContent = course.course_code;
    el.facultyWsTitle.textContent = course.title;

    if (course.has_actual_marks_data) {
      setBadgeElement(el.facultyWsStatusBadge, course.status);
      el.facultyWsStatusBadge.hidden = false;
    } else {
      el.facultyWsStatusBadge.hidden = true;
    }

    const deptLabel = course.department || 'Not provided';
    const credLabel =
      course.credits !== null && course.credits !== undefined ? course.credits : 'Not provided';
    const facLabel = course.faculty_name
      ? `${course.faculty_name}${course.is_faculty_unconfirmed ? ' (Unconfirmed)' : ''}`
      : 'Unassigned';

    el.facultyWsMeta.textContent = `Assigned Faculty: ${facLabel} · Department: ${deptLabel} · Credits: ${credLabel}`;
    el.facultyWsRegCount.textContent = String(ws.registrations.length);

    const editable = course.status === 'draft' || course.status === 'returned';
    el.facultyAssessmentComponent.disabled = !editable;
    el.facultyExamTerm.disabled = !editable;

    // Pre-populate component/exam from existing mark if any
    const firstMark = ws.registrations.find((r) => r.mark)?.mark || null;
    el.facultyAssessmentComponent.value = firstMark?.assessment_component_name || '';
    el.facultyExamTerm.value = firstMark?.academic_examination_or_semester || '';

    if (course.status === 'returned' && course.remarks) {
      el.facultyRemarksAlert.hidden = false;
      el.facultyRemarksText.textContent = course.remarks;
    }

    if (!editable) {
      el.facultyLockedAlert.hidden = false;
      el.facultyLockedText.textContent = `Marks for ${course.course_code} are currently "${STATUS_LABELS[course.status] || course.status}" and locked from editing.`;
    }

    const hasStudents = ws.registrations.length > 0;
    el.btnFacultySaveDraft.disabled = !editable || !hasStudents;
    el.btnFacultySubmitHod.disabled = !editable || !hasStudents;

    if (!hasStudents) {
      el.facultyWsFooterNote.textContent =
        'Marks entry inputs will activate once actual student registrations are imported for this course.';
      el.facultyMarksTbody.innerHTML = `
        <tr>
          <td colspan="6">
            <div class="empty-state-box">
              <strong>No Registered Students Found for ${escapeHtml(course.course_code)}</strong>
              <span>Actual student registrations for this course have not been imported yet. No dummy students or sample marks are shown.</span>
            </div>
          </td>
        </tr>
      `;
      return;
    }

    el.facultyWsFooterNote.textContent =
      'Save entries as a draft anytime, or submit finalized marks for administrative verification.';

    el.facultyMarksTbody.innerHTML = ws.registrations
      .map((reg, idx) => {
        const m = reg.mark;
        const val = m && m.marks_obtained !== null && m.marks_obtained !== undefined ? m.marks_obtained : '';
        const statusCell = m?.submission_status
          ? statusBadgeHtml(m.submission_status)
          : notProvidedHtml('Not entered');
        const enteredBy = m?.entered_by_faculty_name || (state.facultyProfile?.full_name ?? '--');
        return `
          <tr>
            <td class="mono">${escapeHtml(reg.reg_no)}</td>
            <td><strong>${escapeHtml(reg.full_name)}</strong></td>
            <td>${escapeHtml(m?.assessment_component_name || el.facultyAssessmentComponent.value || 'Configurable')}</td>
            <td class="center">
              <input
                type="number"
                class="mark-input fac-mark-input"
                data-idx="${idx}"
                min="0"
                step="0.5"
                placeholder="Marks"
                value="${escapeHtml(val)}"
                ${editable ? '' : 'disabled'}
                aria-label="Marks obtained for ${escapeHtml(reg.reg_no)}"
              />
            </td>
            <td>${statusCell}</td>
            <td class="muted-text">${escapeHtml(enteredBy)}</td>
          </tr>
        `;
      })
      .join('');
  } catch (err) {
    el.facultyCourseWorkspace.hidden = true;
    showAlert('error', 'Course Access Blocked', err?.message || 'Unable to load course marks.');
  }
}

function collectFacultyMarksEntries(requireAllFilled) {
  el.facultyValidationAlert.hidden = true;
  const regs = state.facultyWorkspaceData?.registrations || [];
  const inputs = Array.from(el.facultyMarksTbody.querySelectorAll('.fac-mark-input'));
  let hasError = false;
  let errorMessage = '';
  const entries = [];

  inputs.forEach((input) => {
    input.classList.remove('input-invalid');
    const idx = Number(input.dataset.idx);
    const reg = regs[idx];
    if (!reg) return;

    const raw = input.value.trim();
    if (requireAllFilled && raw === '') {
      input.classList.add('input-invalid');
      hasError = true;
      errorMessage = 'Please enter valid marks for every registered student before submitting for verification.';
      return;
    }

    if (raw === '') {
      entries.push({
        registration_id: reg.registration_id,
        student_id: reg.student_id,
        marks_obtained: null,
      });
      return;
    }

    const num = Number(raw);
    if (!Number.isFinite(num) || num < 0) {
      input.classList.add('input-invalid');
      hasError = true;
      errorMessage = 'Marks obtained must be a valid non-negative number.';
      return;
    }

    entries.push({
      registration_id: reg.registration_id,
      student_id: reg.student_id,
      marks_obtained: Math.round(num * 100) / 100,
    });
  });

  if (hasError) {
    el.facultyValidationText.textContent = errorMessage;
    el.facultyValidationAlert.hidden = false;
    return { valid: false, entries: [] };
  }

  return { valid: true, entries };
}

async function handleFacultySaveDraft() {
  const course = state.facultySelectedCourse;
  if (!course) return;

  const { valid, entries } = collectFacultyMarksEntries(false);
  if (!valid) return;

  el.btnFacultySaveDraft.disabled = true;
  el.btnFacultySaveDraft.textContent = 'Saving Draft...';

  try {
    await srpsData.saveCourseMarksDraft(course.id, {
      entries,
      faculty_id: state.facultyProfile?.id || null,
      assessment_component_name: el.facultyAssessmentComponent.value.trim(),
      academic_examination_or_semester: el.facultyExamTerm.value.trim(),
    });
    showAlert('success', 'Draft Saved', `Marks draft saved for ${course.course_code}.`);
    await selectFacultyCourse(course.id);
  } catch (err) {
    showAlert('error', 'Save Draft Failed', err?.message || 'Could not save marks draft.');
  } finally {
    el.btnFacultySaveDraft.disabled = false;
    el.btnFacultySaveDraft.textContent = 'Save Draft';
  }
}

async function handleFacultySubmitForVerification() {
  const course = state.facultySelectedCourse;
  if (!course) return;

  const { valid, entries } = collectFacultyMarksEntries(true);
  if (!valid) return;

  const { confirmed } = await openConfirmModal({
    title: 'Submit Marks for Verification',
    message: `Submit marks for ${course.course_code} (${course.title}) for verification? Entries will be locked and cannot be edited unless returned for correction.`,
    confirmLabel: 'Submit for Verification',
    confirmVariant: 'primary',
  });

  if (!confirmed) return;

  el.btnFacultySubmitHod.disabled = true;
  el.btnFacultySubmitHod.textContent = 'Submitting...';

  try {
    await srpsData.saveCourseMarksDraft(course.id, {
      entries,
      faculty_id: state.facultyProfile?.id || null,
      assessment_component_name: el.facultyAssessmentComponent.value.trim(),
      academic_examination_or_semester: el.facultyExamTerm.value.trim(),
    });
    await srpsData.submitCourseMarks(course.id);
    showAlert(
      'success',
      'Submitted for Verification',
      `${course.course_code} marks have been submitted and locked for administrative verification.`
    );
    await loadFacultyCourses();
  } catch (err) {
    showAlert('error', 'Submission Failed', err?.message || 'Could not submit marks.');
  } finally {
    el.btnFacultySubmitHod.disabled = false;
    el.btnFacultySubmitHod.textContent = 'Submit for Verification';
  }
}

// ============================================================================
// 3. HOD DASHBOARD — PRESERVED VERIFICATION WORKFLOW
// ============================================================================
async function initHodDashboard() {
  setHodFilter(state.hodFilter || 'submitted');
  await loadHodCourses();
}

function setHodFilter(filter) {
  state.hodFilter = filter;
  renderHeaderForUser();

  renderHodCoursesTable();
}

async function loadHodCourses() {
  el.hodCoursesTbody.innerHTML =
    '<tr><td colspan="8" class="table-empty">Loading departmental courses...</td></tr>';

  try {
    state.hodCourses = await srpsData.getCourses(state.user, state.facultyProfile);
    renderHodCoursesTable();

    if (state.hodSelectedCourse) {
      const refreshed = state.hodCourses.find((c) => c.id === state.hodSelectedCourse.id);
      if (refreshed) {
        await selectHodCourse(refreshed.id);
      }
    }
  } catch (err) {
    el.hodCoursesTbody.innerHTML = `<tr><td colspan="8" class="table-empty">Failed to load courses: ${escapeHtml(err.message)}</td></tr>`;
    showAlert('error', 'HOD Load Failed', err.message);
  }
}

function renderHodCoursesTable() {
  const filter = state.hodFilter;
  const filtered =
    filter === 'all' ? state.hodCourses : state.hodCourses.filter((c) => c.status === filter);

  if (el.kpiHodVisible) el.kpiHodVisible.textContent = String(filtered.length);
  if (el.kpiHodPending) {
    el.kpiHodPending.textContent = String(
      state.hodCourses.filter((c) => c.status === 'submitted').length
    );
  }
  if (el.kpiHodApproved) {
    el.kpiHodApproved.textContent = String(
      state.hodCourses.filter((c) => c.status === 'approved').length
    );
  }
  if (el.kpiHodFilterLabel) {
    el.kpiHodFilterLabel.textContent = `Filter: ${STATUS_LABELS[filter] || 'All Courses'}`;
  }

  if (!filtered.length) {
    el.hodCoursesTbody.innerHTML = `<tr><td colspan="8" class="table-empty">No courses found in "${escapeHtml(filter)}" status.</td></tr>`;
    return;
  }

  el.hodCoursesTbody.innerHTML = filtered
    .map((course) => {
      const isSelected = state.hodSelectedCourse?.id === course.id;
      return `
        <tr class="${isSelected ? 'row-selected' : ''}">
          <td><span class="code-tag mono">${escapeHtml(course.course_code)}</span></td>
          <td><strong>${escapeHtml(course.title)}</strong></td>
          <td>${facultyNameHtml(course.faculty_name, course.is_faculty_unconfirmed)}</td>
          <td>${course.semester ? escapeHtml(course.semester) : notProvidedHtml()}</td>
          <td class="num">${course.credits !== null && course.credits !== undefined ? escapeHtml(course.credits) : notProvidedHtml()}</td>
          <td>${statusBadgeHtml(course.status)}</td>
          <td class="mono muted-text">${course.submitted_at ? escapeHtml(fmtDate(course.submitted_at)) : notProvidedHtml('Not submitted')}</td>
          <td class="actions-col">
            <button type="button" class="btn btn-secondary btn-sm" data-hod-select-course="${escapeHtml(course.id)}">
              Inspect Marks
            </button>
          </td>
        </tr>
      `;
    })
    .join('');
}

async function selectHodCourse(courseId) {
  const course = state.hodCourses.find((c) => c.id === courseId);
  if (!course) return;

  state.hodSelectedCourse = course;
  renderHodCoursesTable();

  el.hodCourseWorkspace.hidden = false;
  el.hodWsCode.textContent = course.course_code;
  el.hodWsTitle.textContent = course.title;
  setBadgeElement(el.hodWsStatusBadge, course.status);
  el.hodWsMeta.textContent = `Faculty: ${course.faculty_name || 'Unassigned'} · Semester: ${course.semester || 'Not provided'} · Credits: ${course.credits ?? 'Not provided'}`;

  if (course.remarks) {
    el.hodWsRemarksBanner.hidden = false;
    el.hodWsRemarksText.textContent = course.remarks;
  } else {
    el.hodWsRemarksBanner.hidden = true;
  }

  const canReview = course.status === 'submitted';
  el.hodWsActions.hidden = !canReview;
  el.hodMarksTbody.innerHTML =
    '<tr><td colspan="7" class="table-empty">Loading course marks...</td></tr>';

  try {
    const ws = await srpsData.getCourseMarksWorkspace(course.id);
    state.hodWorkspaceData = ws;
    el.hodWsCount.textContent = String(ws.registrations.length);
    const recordedCount = ws.registrations.filter(
      (r) => r.mark && r.mark.marks_obtained !== null
    ).length;
    el.hodWsAvg.textContent = ws.registrations.length > 0 ? String(recordedCount) : '--';
    if (el.kpiHodAvg) {
      el.kpiHodAvg.textContent = ws.registrations.length > 0 ? `${recordedCount}/${ws.registrations.length}` : '--';
    }

    if (!ws.registrations.length) {
      el.hodMarksTbody.innerHTML = `
        <tr>
          <td colspan="7">
            <div class="empty-state-box">
              <strong>No Registered Students</strong>
              <span>No student registrations or marks entries exist for ${escapeHtml(course.course_code)} yet.</span>
            </div>
          </td>
        </tr>
      `;
      return;
    }

    el.hodMarksTbody.innerHTML = ws.registrations
      .map((reg) => {
        const m = reg.mark;
        return `
          <tr>
            <td class="mono">${escapeHtml(reg.reg_no)}</td>
            <td>${escapeHtml(reg.full_name)}</td>
            <td>${escapeHtml(m?.assessment_component_name || 'Not provided')}</td>
            <td>${escapeHtml(m?.academic_examination_or_semester || 'Not provided')}</td>
            <td class="num">${m && m.marks_obtained !== null ? fmtScore(m.marks_obtained) : '--'}</td>
            <td>${m?.submission_status ? statusBadgeHtml(m.submission_status) : notProvidedHtml('No entry')}</td>
            <td class="muted-text">${escapeHtml(m?.entered_by_faculty_name || course.faculty_name || '--')}</td>
          </tr>
        `;
      })
      .join('');
  } catch (err) {
    el.hodMarksTbody.innerHTML = `<tr><td colspan="7" class="table-empty">Error loading marks: ${escapeHtml(err.message)}</td></tr>`;
    showAlert('error', 'Failed to Load Marks', err.message);
  }
}

async function handleHodApprove() {
  const course = state.hodSelectedCourse;
  if (!course) return;

  const { confirmed } = await openConfirmModal({
    title: 'Approve Submitted Marks',
    message: `Approve marks submission for ${course.course_code} (${course.title})?`,
    confirmLabel: 'Approve Submission',
    confirmVariant: 'success',
  });
  if (!confirmed) return;

  el.btnHodApprove.disabled = true;
  el.btnHodApprove.textContent = 'Approving...';
  try {
    await srpsData.reviewCourseMarks(course.id, 'approve');
    showAlert('success', 'Course Approved', `${course.course_code} marks have been approved.`);
    await loadHodCourses();
  } catch (err) {
    showAlert('error', 'Approval Failed', err.message || 'Could not approve course.');
  } finally {
    el.btnHodApprove.disabled = false;
    el.btnHodApprove.textContent = 'Approve Submission';
  }
}

async function handleHodReturn() {
  const course = state.hodSelectedCourse;
  if (!course) return;

  const { confirmed, remarks } = await openConfirmModal({
    title: 'Return Course for Correction',
    message: `Return ${course.course_code} (${course.title}) to the assigned faculty member for corrections. Remarks are mandatory.`,
    confirmLabel: 'Return for Correction',
    confirmVariant: 'danger-outline',
    requireRemarks: true,
  });
  if (!confirmed) return;

  el.btnHodReturn.disabled = true;
  el.btnHodReturn.textContent = 'Returning...';
  try {
    await srpsData.reviewCourseMarks(course.id, 'return', remarks);
    showAlert('warning', 'Returned to Faculty', `${course.course_code} has been returned with remarks.`);
    await loadHodCourses();
  } catch (err) {
    showAlert('error', 'Return Failed', err.message || 'Could not return course.');
  } finally {
    el.btnHodReturn.disabled = false;
    el.btnHodReturn.textContent = 'Return for Correction';
  }
}

// ============================================================================
// 4. STUDENT PORTAL — PRESERVED GRADE MEMO, CSV, PDF & PRINT WORKFLOW
// ============================================================================
async function initStudentPortal() {
  el.studentPrintDate.textContent = new Date().toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });

  el.studentProfileName.textContent = state.user?.full_name || '--';
  el.studentProfileRegno.textContent = state.studentProfile?.reg_no || '--';
  el.studentProfileProgramme.textContent = state.studentProfile?.programme || 'Not provided';
  el.studentProfileBatch.textContent = state.studentProfile
    ? `Semester ${state.studentProfile.semester ?? '--'} · Batch ${state.studentProfile.batch_year ?? '--'}`
    : 'Not provided';

  await loadStudentResults();
}

function setStudentDownloadButtonsEnabled(enabled) {
  if (el.btnStudentDownloadPdf) el.btnStudentDownloadPdf.disabled = !enabled;
  if (el.btnStudentDownloadCsv) el.btnStudentDownloadCsv.disabled = !enabled;
}

function getStudentExportFilename(ext) {
  const rawReg = el.studentProfileRegno?.textContent?.trim() || 'Student';
  const safeReg = rawReg.replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '') || 'Student';
  return `VVITU_Result_Statement_${safeReg}.${ext}`;
}

function escapeCsvCell(value) {
  let str = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function downloadStudentResultCsv() {
  const rows = state.studentResults || [];
  if (!rows.length) {
    showAlert('info', 'No Results Available', 'Published results must be loaded before downloading.');
    return;
  }

  const lines = [
    ['Vasireddy Venkatadri International Technological University (VVITU)', 'Student Result Statement']
      .map(escapeCsvCell)
      .join(','),
    ['Course Code', 'Course Title', 'Credits', 'Mid /30', 'CA /30', 'Internal /60', 'External /40', 'Total /100', 'Grade']
      .map(escapeCsvCell)
      .join(','),
    ...rows.map((row) =>
      [
        row.course_code || '--',
        row.title || '--',
        row.credits ?? 0,
        fmtScore(row.mid_total),
        fmtScore(row.ca_total),
        fmtScore(row.internal_total),
        fmtScore(row.external_total),
        fmtScore(row.total),
        String(row.grade || '--').toUpperCase(),
      ]
        .map(escapeCsvCell)
        .join(',')
    ),
  ];

  const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = getStudentExportFilename('csv');
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function downloadStudentResultPdf() {
  const rows = state.studentResults || [];
  if (!rows.length) {
    showAlert('info', 'No Results Available', 'Published results must be loaded before downloading.');
    return;
  }

  try {
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.text('Vasireddy Venkatadri International Technological University', 14, 22);
    doc.setFontSize(9.5);
    doc.text('PROVISIONAL SEMESTER GRADE MEMO & RESULT STATEMENT', 14, 29);

    autoTable(doc, {
      startY: 36,
      head: [['Code', 'Course Title', 'Credits', 'Mid', 'CA', 'Internal', 'External', 'Total', 'Grade']],
      body: rows.map((r) => [
        r.course_code || '--',
        r.title || '--',
        String(r.credits ?? '--'),
        fmtScore(r.mid_total),
        fmtScore(r.ca_total),
        fmtScore(r.internal_total),
        fmtScore(r.external_total),
        fmtScore(r.total),
        String(r.grade || '--').toUpperCase(),
      ]),
    });

    doc.save(getStudentExportFilename('pdf'));
    showAlert('success', 'Result Downloaded', `Saved ${getStudentExportFilename('pdf')} to your device.`);
  } catch (err) {
    showAlert('error', 'Download Failed', err?.message || 'Unable to generate PDF statement.');
  }
}

async function loadStudentResults() {
  setStudentDownloadButtonsEnabled(false);
  el.studentResultsTbody.innerHTML =
    '<tr><td colspan="9" class="table-empty">Fetching published results...</td></tr>';

  try {
    const rawRows = await srpsData.getStudentPublishedResults(state.studentProfile);
    const publishedRows = rawRows.filter((r) => !r.status || r.status === 'published');
    state.studentResults = publishedRows;

    if (!publishedRows.length) {
      el.studentResultsTbody.innerHTML =
        '<tr><td colspan="9" class="table-empty">No published course results are available yet.</td></tr>';
      el.studentTotalCourses.textContent = '0';
      el.studentTotalCredits.textContent = '0';
      el.studentEarnedCredits.textContent = '0';
      el.studentSgpa.textContent = '--';
      if (el.kpiStudentCourses) el.kpiStudentCourses.textContent = '0';
      if (el.kpiStudentCredits) el.kpiStudentCredits.textContent = '0';
      if (el.kpiStudentEarned) el.kpiStudentEarned.textContent = '0';
      if (el.kpiStudentSgpa) el.kpiStudentSgpa.textContent = '--';
      return;
    }

    let totalCredits = 0;
    let earnedCredits = 0;
    let weightedPoints = 0;

    el.studentResultsTbody.innerHTML = publishedRows
      .map((row) => {
        const credits = Number(row.credits ?? 0);
        const grade = String(row.grade || '--').toUpperCase();
        if (!Number.isNaN(credits) && credits > 0) {
          totalCredits += credits;
          weightedPoints += credits * (GRADE_POINTS[grade] ?? 0);
          if (grade !== 'F' && grade !== 'AB' && grade !== 'FAIL' && grade !== '--') {
            earnedCredits += credits;
          }
        }
        const isFail = grade === 'F' || grade === 'AB' || grade === 'FAIL';
        return `
          <tr>
            <td class="mono">${escapeHtml(row.course_code || '--')}</td>
            <td><strong>${escapeHtml(row.title || '--')}</strong></td>
            <td class="num">${escapeHtml(credits)}</td>
            <td class="num">${fmtScore(row.mid_total)}</td>
            <td class="num">${fmtScore(row.ca_total)}</td>
            <td class="num">${fmtScore(row.internal_total)}</td>
            <td class="num">${fmtScore(row.external_total)}</td>
            <td class="num calc-col">${fmtScore(row.total)}</td>
            <td class="center"><span class="${isFail ? 'grade-pill grade-fail' : 'grade-pill'}">${escapeHtml(grade)}</span></td>
          </tr>
        `;
      })
      .join('');

    const sgpaVal = totalCredits > 0 ? (weightedPoints / totalCredits).toFixed(2) : '--';
    el.studentTotalCourses.textContent = String(publishedRows.length);
    el.studentTotalCredits.textContent = String(totalCredits);
    el.studentEarnedCredits.textContent = String(earnedCredits);
    el.studentSgpa.textContent = sgpaVal;

    if (el.kpiStudentCourses) el.kpiStudentCourses.textContent = String(publishedRows.length);
    if (el.kpiStudentCredits) el.kpiStudentCredits.textContent = String(totalCredits);
    if (el.kpiStudentEarned) el.kpiStudentEarned.textContent = String(earnedCredits);
    if (el.kpiStudentSgpa) el.kpiStudentSgpa.textContent = sgpaVal;
    setStudentDownloadButtonsEnabled(true);
  } catch (err) {
    el.studentResultsTbody.innerHTML = `<tr><td colspan="9" class="table-empty">Failed to load results: ${escapeHtml(err.message)}</td></tr>`;
    showAlert('error', 'Results Load Failed', err.message);
  }
}

// ============================================================================
// EVENT BINDING & BOOTSTRAP
// ============================================================================
function bindEvents() {
  if (el.btnThemeToggle) el.btnThemeToggle.addEventListener('click', toggleTheme);

  el.btnDismissAlert.addEventListener('click', clearAlert);
  el.loginForm.addEventListener('submit', handleLoginSubmit);
  el.btnSignOut.addEventListener('click', handleSignOut);

  // 1-click quick-fill buttons for Admin, HOD, and the 9 actual assigned faculty
  document.querySelectorAll('[data-demo-email]').forEach((btn) => {
    btn.addEventListener('click', () => {
      el.loginEmail.value = btn.dataset.demoEmail || '';
      el.loginPassword.value = btn.dataset.demoPass || '';
      clearLoginError();
      el.loginEmail.focus();
    });
  });

  // Confirmation modal
  el.btnConfirmClose.addEventListener('click', () => resolveConfirmModal(false));
  el.btnConfirmCancel.addEventListener('click', () => resolveConfirmModal(false));
  el.btnConfirmOk.addEventListener('click', () => resolveConfirmModal(true));

  // Assign Faculty modal
  el.btnAssignClose.addEventListener('click', closeAssignFacultyModal);
  el.btnAssignCancel.addEventListener('click', closeAssignFacultyModal);
  el.btnAssignSave.addEventListener('click', handleSaveFacultyAssignment);

  // Student Sync / Import & Assign All modal
  if (el.btnAdminOpenStudentSync) el.btnAdminOpenStudentSync.addEventListener('click', openStudentSyncModal);
  if (el.btnAdminOpenStudentSyncMaster) el.btnAdminOpenStudentSyncMaster.addEventListener('click', openStudentSyncModal);
  if (el.btnAdminAssignAllStudents) el.btnAdminAssignAllStudents.addEventListener('click', handleAssignAllStudentsToAllCourses);
  if (el.btnAdminAssignAllStudentsMaster) el.btnAdminAssignAllStudentsMaster.addEventListener('click', handleAssignAllStudentsToAllCourses);
  if (el.btnSyncClose) el.btnSyncClose.addEventListener('click', closeStudentSyncModal);
  if (el.btnSyncCancel) el.btnSyncCancel.addEventListener('click', closeStudentSyncModal);
  if (el.btnSyncSubmit) el.btnSyncSubmit.addEventListener('click', handleStudentSyncSubmit);
  document.querySelectorAll('[data-sync-tab]').forEach((btn) => {
    btn.addEventListener('click', () => setSyncTab(btn.dataset.syncTab));
  });
  if (el.syncCsvFile) {
    el.syncCsvFile.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const text = await file.text();
      if (el.syncCsvText) el.syncCsvText.value = text;
    });
  }

  // Edit Faculty Name modal
  if (el.btnEditFacClose) el.btnEditFacClose.addEventListener('click', closeEditFacultyModal);
  if (el.btnEditFacCancel) el.btnEditFacCancel.addEventListener('click', closeEditFacultyModal);
  if (el.btnEditFacSave) el.btnEditFacSave.addEventListener('click', handleSaveFacultyName);
  if (el.adminFacultyTbody) {
    el.adminFacultyTbody.addEventListener('click', (e) => {
      const editBtn = e.target.closest('[data-admin-edit-faculty]');
      if (editBtn) openEditFacultyModal(editBtn.dataset.adminEditFaculty);
    });
  }

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (!el.confirmModal.hidden) resolveConfirmModal(false);
      if (!el.assignModal.hidden) closeAssignFacultyModal();
      if (el.studentSyncModal && !el.studentSyncModal.hidden) closeStudentSyncModal();
      if (el.editFacultyModal && !el.editFacultyModal.hidden) closeEditFacultyModal();
    }
  });

  // Direct URL hash monitoring (verified against backend)
  window.addEventListener('hashchange', handleHashRouteChange);

  // Public Opening Page <-> Login navigation
  if (el.btnHeaderLogin) {
    el.btnHeaderLogin.addEventListener('click', () => showPublicView('login'));
  }
  if (el.btnHeaderHome) {
    el.btnHeaderHome.addEventListener('click', () => showPublicView('landing'));
  }
  if (el.btnLoginBackHome) {
    el.btnLoginBackHome.addEventListener('click', () => showPublicView('landing'));
  }
  if (el.brandHome) {
    el.brandHome.addEventListener('click', (e) => {
      e.preventDefault();
      if (!state.user) {
        showPublicView('landing');
      } else {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    });
  }

  document.querySelectorAll('[data-open-login]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const prefill = btn.dataset.openLogin || '';
      showPublicView('login', prefill);
    });
  });

  document.querySelectorAll('[data-landing-scroll]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = document.querySelector(btn.dataset.landingScroll || '');
      if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  });

  // Header navigation delegation
  el.headerNav.addEventListener('click', (e) => {
    const landingScrollBtn = e.target.closest('[data-landing-scroll]');
    if (landingScrollBtn) {
      const target = document.querySelector(landingScrollBtn.dataset.landingScroll || '');
      if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    const adminBtn = e.target.closest('[data-header-admin-tab]');
    if (adminBtn) {
      switchAdminTab(adminBtn.dataset.headerAdminTab);
      return;
    }
    const hodBtn = e.target.closest('[data-header-hod-filter]');
    if (hodBtn) {
      setHodFilter(hodBtn.dataset.headerHodFilter);
    }
  });

  // Admin Course Management actions

  if (el.adminCourseSearch) {
    el.adminCourseSearch.addEventListener('input', renderAdminCoursesTable);
  }
  el.adminStatusFilter.addEventListener('change', () => {
    state.adminStatusFilter = el.adminStatusFilter.value;
    renderAdminCoursesTable();
  });
  el.btnAdminRefreshCourses.addEventListener('click', loadAdminCourses);

  el.adminCoursesTbody.addEventListener('click', (e) => {
    const assignBtn = e.target.closest('[data-admin-assign-course]');
    if (assignBtn) {
      openAssignFacultyModal(assignBtn.dataset.adminAssignCourse);
      return;
    }
    const inspectBtn = e.target.closest('[data-admin-inspect-course]');
    if (inspectBtn) {
      inspectAdminCourse(inspectBtn.dataset.adminInspectCourse);
    }
  });

  if (el.adminTrackingTbody) {
    el.adminTrackingTbody.addEventListener('click', (e) => {
      const inspectBtn = e.target.closest('[data-admin-inspect-course]');
      if (inspectBtn) {
        inspectAdminCourse(inspectBtn.dataset.adminInspectCourse);
      }
    });
  }

  // Admin Marks Processing: Live external raw calculation + Save / Calculate / Publish
  if (el.adminMarksTbody) {
    el.adminMarksTbody.addEventListener('input', (e) => {
      if (e.target.classList.contains('admin-ext-input')) {
        recalculateAdminLivePreview();
      }
    });
  }
  if (el.btnAdminSaveExternal) {
    el.btnAdminSaveExternal.addEventListener('click', handleAdminSaveExternal);
  }
  if (el.btnAdminCalculate) {
    el.btnAdminCalculate.addEventListener('click', handleAdminCalculate);
  }
  if (el.btnAdminPublish) {
    el.btnAdminPublish.addEventListener('click', handleAdminPublish);
  }

  el.adminStudentSearch.addEventListener('input', renderAdminStudentsTable);
  el.adminFacultySearch.addEventListener('input', renderAdminFacultyTable);
  el.btnAdminRefreshMaster.addEventListener('click', loadAdminMasterData);

  el.adminAuditSearch.addEventListener('input', renderAdminAuditTable);
  el.btnAdminRefreshAudit.addEventListener('click', loadAdminAuditLogs);

  // Faculty actions
  el.btnFacultyRefresh.addEventListener('click', loadFacultyCourses);
  el.facultyCoursesTbody.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-faculty-select-course]');
    if (btn) selectFacultyCourse(btn.dataset.facultySelectCourse);
  });
  el.btnFacultySaveDraft.addEventListener('click', handleFacultySaveDraft);
  el.btnFacultySubmitHod.addEventListener('click', handleFacultySubmitForVerification);

  // HOD actions
  el.btnHodRefresh.addEventListener('click', loadHodCourses);
  el.hodCoursesTbody.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-hod-select-course]');
    if (btn) selectHodCourse(btn.dataset.hodSelectCourse);
  });
  el.btnHodApprove.addEventListener('click', handleHodApprove);
  el.btnHodReturn.addEventListener('click', handleHodReturn);

  // Student actions
  el.btnStudentRefresh.addEventListener('click', loadStudentResults);
  if (el.btnStudentDownloadCsv) {
    el.btnStudentDownloadCsv.addEventListener('click', downloadStudentResultCsv);
  }
  if (el.btnStudentDownloadPdf) {
    el.btnStudentDownloadPdf.addEventListener('click', downloadStudentResultPdf);
  }
  el.btnStudentPrint.addEventListener('click', () => window.print());
}

async function bootstrap() {
  applyTheme(safeThemeRead() === 'dark' ? 'dark' : 'light');
  bindEvents();

  await srpsData.init();

  try {
    const restored = await srpsData.restoreSession();
    if (restored?.user) {
      state.session = restored.session;
      state.user = restored.user;
      state.facultyProfile = restored.facultyProfile || null;
      state.studentProfile = restored.studentProfile || null;
    }
  } catch (err) {
    showLoginError(err?.message || 'Session expired. Please sign in again.');
  }

  await routeToRoleDashboard();
}

bootstrap().catch((err) => {
  console.warn('VVITU SRPS: Bootstrap error:', err);
});
