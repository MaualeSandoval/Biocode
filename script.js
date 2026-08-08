let students = [
  ['Alejandro Velasco', '20260101', 'A', 'present', '07:04 AM', 'Biometria', null],
  ['Ruben Melara', '20260102', 'A', 'late', '07:26 AM', 'QR', null],
  ['Isabella Alvarado', '20260103', 'A', 'present', '07:01 AM', 'Biometria', null],
  ['Daniela Cruz', '20260104', 'A', 'present', '07:08 AM', 'QR', null],
  ['Mateo Hernandez', '20260105', 'A', 'absent', '--', '--', null],
  ['Sofia Martinez', '20260106', 'A', 'present', '07:03 AM', 'Biometria', null],
  ['Carlos Flores', '20260107', 'B', 'present', '07:06 AM', 'Biometria', null],
  ['Valeria Ramos', '20260108', 'B', 'late', '07:31 AM', 'QR', null],
  ['Emiliano Torres', '20260109', 'B', 'present', '07:00 AM', 'Biometria', null],
  ['Camila Reyes', '20260110', 'B', 'absent', '--', '--', null],
  ['Gabriel Mendoza', '20260111', 'B', 'present', '07:05 AM', 'QR', null],
  ['Lucia Pineda', '20260112', 'B', 'present', '07:02 AM', 'Biometria', null]
];

// Preparado para Supabase: photoURL debe guardar solo la URL/ruta de Storage, nunca Base64.
const photoState = new Map();
const photoMaxBytes = 5 * 1024 * 1024;
const allowedPhotoTypes = ['image/jpeg', 'image/png', 'image/webp'];

// ==========================================
// SUPABASE CONFIGURATION
// ==========================================
// La Publishable Key debe inyectarse en runtime por el hosting o el proceso de build.
// Nunca colocar aquí una secret/service_role key ni una contraseña de PostgreSQL.
// Ejemplo de configuración de despliegue: window.__BIOCODE_CONFIG__ = { supabasePublishableKey: 'sb_publishable_...' };
const SUPABASE_URL = 'https://cxfysgcnowgtizbkhzvx.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = window.__BIOCODE_CONFIG__?.supabasePublishableKey || '';
const INSTITUTIONAL_DOMAIN = window.__BIOCODE_CONFIG__?.institutionalDomain || 'TU_DOMINIO_INSTITUCIONAL';
const supabaseConfigured = Boolean(SUPABASE_URL && SUPABASE_PUBLISHABLE_KEY);
let supabaseClient = supabaseConfigured && window.supabase?.createClient
  ? window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY)
  : null;
const STUDENT_PHOTOS_BUCKET = 'student-photos';

function ensureSupabaseClient() {
  if (supabaseClient || !supabaseConfigured) return Promise.resolve(supabaseClient);
  return new Promise(resolve => {
    const existing = document.querySelector('script[data-supabase-sdk]');
    const script = existing || document.createElement('script');
    const finish = () => {
      supabaseClient = window.supabase?.createClient?.(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY) || null;
      resolve(supabaseClient);
    };
    script.addEventListener('load', finish, { once: true });
    script.addEventListener('error', () => resolve(null), { once: true });
    if (!existing) {
      script.src = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.min.js';
      script.dataset.supabaseSdk = 'true';
      document.head.appendChild(script);
    } else if (window.supabase) finish();
  });
}

const roleDestinations = {
  usuario: 'usuario.html',
  docente: 'docente.html',
  editor: 'editor.html',
  administrador: 'administrador.html'
};

function isInstitutionalEmail(email) {
  return INSTITUTIONAL_DOMAIN !== 'TU_DOMINIO_INSTITUCIONAL' && email?.toLowerCase().endsWith(`@${INSTITUTIONAL_DOMAIN.toLowerCase()}`);
}

async function redirectAuthenticatedUser(user) {
  if (!supabaseClient || !user) return;
  const email = user.email || '';
  if (!isInstitutionalEmail(email)) {
    showToast('Debes utilizar tu cuenta institucional.', 'error');
    await supabaseClient.auth.signOut();
    return;
  }
  // TODO: Consultar profiles por auth_user_id con RLS en Supabase.
  const { data: profile, error } = await supabaseClient.from('profiles').select('role, active').eq('auth_user_id', user.id).maybeSingle();
  if (error || !profile) {
    showToast('Tu cuenta todavía no está registrada en BIOCODE.', 'warning');
    await supabaseClient.auth.signOut();
    return;
  }
  if (!profile.active) {
    showToast('Tu cuenta está desactivada.', 'error');
    await supabaseClient.auth.signOut();
    return;
  }
  const destination = roleDestinations[profile.role];
  if (!destination) {
    showToast('Tu cuenta no tiene un rol asignado.', 'warning');
    return;
  }
  showToast('Inicio de sesión correcto.', 'success');
  window.location.href = destination;
}

async function loginWithGoogle() {
  if (!supabaseClient) {
    showToast('Modo demostración: configura Supabase para activar Google OAuth.', 'info');
    return;
  }
  const { error } = await supabaseClient.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: `${window.location.origin}/index.html` }
  });
  if (error) showToast('No fue posible iniciar sesión con Google. Intenta nuevamente.', 'error');
}

async function loginWithPassword(email, password) {
  if (!supabaseClient) {
    showToast('Modo demostración: configura Supabase para activar el acceso por correo.', 'info');
    return;
  }
  const { data, error } = await supabaseClient.auth.signInWithPassword({ email, password });
  if (error) {
    showToast('Correo o contraseña incorrectos.', 'error');
    return;
  }
  await redirectAuthenticatedUser(data.user);
}

async function checkSupabaseSession() {
  if (!supabaseClient) return;
  const { data } = await supabaseClient.auth.getSession();
  if (data.session?.user) await redirectAuthenticatedUser(data.session.user);
}

async function protectInternalPage() {
  if (!supabaseClient || document.body.dataset.page === 'login') return;
  const { data } = await supabaseClient.auth.getSession();
  if (!data.session?.user) {
    window.location.href = 'index.html';
    return;
  }
  const { data: profile } = await supabaseClient.from('profiles').select('role, active').eq('auth_user_id', data.session.user.id).maybeSingle();
  const currentPage = document.body.dataset.page;
  if (!profile?.active || roleDestinations[profile.role] !== `${currentPage}.html`) window.location.href = roleDestinations[profile?.role] || 'index.html';
}

async function signOutToIndex() {
  if (supabaseClient) await supabaseClient.auth.signOut();
  window.location.href = 'index.html';
}

function toStudentDocument(student) {
  const [name, nie, section, attendanceStatus, entryTime, method, photoURL = null] = student;
  return { id: nie, name, nie, grade: '2° Técnico', section, shift: 'Matutino', email: null, photoURL, status: attendanceStatus, entryTime, method };
}

const statusLabels = { present: 'Presente', late: 'Tarde', absent: 'Ausente', justified: 'Justificada' };
const rolePages = { Usuario: 'usuario.html', Docente: 'docente.html', Editor: 'editor.html', Administrador: 'administrador.html' };
const demoSubjects = ['Desarrollo de Software', 'Matemática', 'Lenguaje', 'Inglés', 'Ciencias', 'Servicios Turísticos'];
const demoTeacherAssignments = [
  ['Mauricio Rivera', 'mauricio@cefram.edu.sv', 'Desarrollo de Software', '2° Año · A', 'Ambas jornadas'],
  ['Carolina Méndez', 'carolina@cefram.edu.sv', 'Matemática', '2° Año · A', 'Matutino'],
  ['Lucía Campos', 'lucia@cefram.edu.sv', 'Servicios Turísticos', '1° Año · B', 'Vespertino']
];
const catalogs = { programs: [], years: [], sections: [], subjects: [], assignments: [], schedules: [] };

const supabaseData = {
  async select(table, columns = '*') {
    if (!supabaseClient) return { data: null, error: null };
    const { data, error } = await supabaseClient.from(table).select(columns);
    return { data, error };
  },
  async loadStudents() {
    const { data, error } = await this.select('students');
    if (error) {
      console.error('No se pudieron cargar estudiantes:', error);
      students = [];
      return;
    }
    if (!data?.length) {
      students = [];
      return;
    }
    students = data.map(student => [
      student.full_name || student.name || '',
      student.nie || student.id,
      student.section_name || student.section || '',
      student.status || 'absent',
      student.entry_time || '--',
      student.registration_method || student.method || 'Manual',
      student.photo_url || student.photoURL || null,
      student.section_id || student.sectionId || null,
      student.program_id || null,
      student.academic_year_id || student.year_id || null,
      student.program_name || '',
      student.academic_year_name || ''
    ]);
  },
  async loadCatalogs() {
    const [programs, years, sections, subjects, assignments, schedules] = await Promise.all([
      this.select('programs'), this.select('academic_years'), this.select('sections'),
      this.select('subjects'), this.select('teacher_assignments'), this.select('schedules')
    ]);
    catalogs.programs = programs.data || [];
    catalogs.years = years.data || [];
    catalogs.sections = sections.data || [];
    catalogs.subjects = subjects.data || [];
    catalogs.assignments = assignments.data || [];
    catalogs.schedules = schedules.data || [];
  },
  async loadAttendance() {
    const { data } = await this.select('attendance');
    return data || [];
  },
  async audit(action, entity, entityId, metadata = {}) {
    if (!supabaseClient) return;
    const { error } = await supabaseClient.from('audit_logs').insert({ action, entity, entity_id: entityId, metadata });
    if (error) console.error('No se pudo registrar auditoría:', error);
  },
  async insert(table, payload, auditAction, entity = table) {
    if (!supabaseClient) return { data: null, error: null };
    const { data, error } = await supabaseClient.from(table).insert(payload).select().single();
    if (!error && auditAction) await this.audit(auditAction, entity, data?.id, payload);
    return { data, error };
  },
  async update(table, id, payload, auditAction, entity = table) {
    if (!supabaseClient) return { data: null, error: null };
    const { data, error } = await supabaseClient.from(table).update(payload).eq('id', id).select().single();
    if (!error && auditAction) await this.audit(auditAction, entity, id, payload);
    return { data, error };
  }
};

function catalogPrograms() {
  if (supabaseConfigured) return catalogs.programs;
  return catalogs.programs.length ? catalogs.programs : [
    { id: 'demo-general', name: 'Bachillerato General', duration_years: 2 },
    { id: 'demo-software', name: 'Técnico en Desarrollo de Software', duration_years: 3 },
    { id: 'demo-tourism', name: 'Técnico en Servicios Turísticos', duration_years: 3 }
  ];
}

function catalogSections(programId = '', yearId = '') {
  return catalogs.sections.filter(section => (!programId || section.program_id === programId) && (!yearId || section.academic_year_id === yearId) && section.active !== false);
}

function catalogSubjects() {
  if (supabaseConfigured) return catalogs.subjects;
  return catalogs.subjects.length ? catalogs.subjects : demoSubjects.map((name, index) => ({ id: `demo-subject-${index}`, name, type: 'Asignatura' }));
}

function teacherAssignmentMarkup() {
  const programs = catalogPrograms();
  const gradeSections = catalogs.sections.length
    ? catalogs.sections.filter(section => section.active !== false).map(section => `<option value="${section.id}">${section.program_name || section.program || ''} · ${section.academic_year_name || section.year_name || ''} · ${section.name || section.code}</option>`).join('')
    : programs.flatMap(program => Array.from({ length: Number(program.duration_years) || 1 }, (_, index) => ['A', 'B'].map(section => `<option value="demo-${program.id}-${index + 1}-${section}">${program.name} · ${index + 1}° Año · ${section}</option>`))).flat(2).join('');
  const subjectOptions = catalogSubjects().map(subject => `<option value="${subject.id}">${subject.name}</option>`).join('');
  const readOnlyShift = document.body.dataset.page === 'editor';
  return `<div class="teacher-assignment"><label>Materia<select name="subject[]">${subjectOptions}</select></label><label>Programa, año y sección<select name="section_id[]">${gradeSections}</select></label><label>Jornada<select name="shift[]"${readOnlyShift ? ' disabled' : ''}><option>Matutino</option><option>Vespertino</option><option>Ambas jornadas</option></select></label><button type="button" class="btn btn-danger btn-small" data-remove-assignment>Eliminar</button></div>`;
}

function teacherModalMarkup() {
  return `<div class="modal" id="teacherModal" aria-hidden="true"><div class="modal-backdrop"></div><div class="modal-box"><button class="modal-close" data-close-modal="teacherModal">×</button><h2>Agregar docente</h2><p>Registra al docente y una o varias materias con sus secciones.</p><form class="modal-form" data-demo-form="Docente guardado correctamente."><label class="full-field">Nombre completo<input required name="teacherName" placeholder="Nombre y apellidos"></label><label>Correo institucional<input required type="email" name="teacherEmail" placeholder="docente@cefram.edu.sv"></label><label>Contraseña de acceso<div class="password-field"><input required minlength="8" type="password" name="teacherPassword" placeholder="Mínimo 8 caracteres"><button type="button" data-toggle-password aria-label="Mostrar contraseña">Ver</button></div><small>Se enviará a Supabase Auth; no se guardará en la base de datos.</small></label><label>Estado<select name="teacherStatus"><option>Activo</option><option>Inactivo</option></select></label><div class="full-field"><div class="assignment-heading"><strong>Materias y secciones asignadas</strong><button type="button" class="btn btn-secondary btn-small" data-add-assignment>＋ Agregar materia</button></div><div class="assignment-list">${teacherAssignmentMarkup()}</div></div><div class="modal-actions full-field"><button type="button" class="btn btn-secondary" data-close-modal="teacherModal">Cancelar</button><button class="btn btn-primary">Guardar docente</button></div></form></div></div>`;
}

function teacherTableMarkup() {
  const isAdmin = document.body.dataset.page === 'administrador';
  const actionHeader = isAdmin ? 'Acciones' : 'Consulta';
  const source = catalogs.assignments.length ? catalogs.assignments.map(item => [item.teacher_name || item.name, item.email || '', item.subject_name || item.subject || '', item.section_name || item.section || '', item.shift || 'Matutino']) : demoTeacherAssignments;
  const rows = source.map(([name, email, subject, section, shift]) => `<tr><td><div class="person"><span class="avatar">${initials(name || '?')}</span><strong>${name || 'Sin nombre'}</strong></div></td><td>${email}</td><td>${subject}</td><td>${section}</td><td>${shift}</td><td><span class="badge badge-connected">Activo</span></td><td><button class="btn btn-secondary btn-small" data-modal="teacherModal">Editar</button>${isAdmin ? ' <button class="btn btn-danger btn-small" data-confirm-action="¿Eliminar a este docente?">Eliminar</button>' : ''}</td></tr>`).join('');
  return `<div class="card panel"><div class="panel-header"><div><h3>Docentes registrados</h3><p>Un docente puede tener varias materias en la misma sección.</p></div><button class="btn btn-primary" data-modal="teacherModal">＋ Agregar docente</button></div><div class="table-wrap"><table data-teacher-table><thead><tr><th>Nombre</th><th>Correo</th><th>Materia</th><th>Grado y sección</th><th>Jornada</th><th>Estado</th><th>${actionHeader}</th></tr></thead><tbody>${rows}</tbody></table></div></div>`;
}

function ensureTeacherManager() {
  if (!['editor', 'administrador'].includes(document.body.dataset.page)) return;
  if (!document.getElementById('teacherModal')) document.body.insertAdjacentHTML('beforeend', teacherModalMarkup());
  const title = document.querySelector('#docentes');
  if (!title) {
    const section = document.createElement('div');
    section.id = 'docentes';
    section.className = 'section-title';
    section.innerHTML = '<h2>Docentes</h2><p>Materias y secciones asignadas</p>';
    document.querySelector('#horarios')?.before(section);
    section.insertAdjacentHTML('afterend', teacherTableMarkup());
  } else if (!title.querySelector('[data-modal="teacherModal"]')) {
    const button = document.createElement('button');
    button.className = 'btn btn-primary';
    button.dataset.modal = 'teacherModal';
    button.textContent = '＋ Agregar docente';
    title.querySelector('h2')?.parentElement.appendChild(button);
  }
  if (catalogs.assignments.length && title.nextElementSibling?.querySelector('table')) {
    const currentPanel = title.nextElementSibling;
    const replacement = document.createElement('div');
    replacement.innerHTML = teacherTableMarkup();
    currentPanel.replaceWith(replacement.firstElementChild);
  }
  if (document.body.dataset.page === 'administrador') {
    const adminTable = title.nextElementSibling?.querySelector('table');
    if (adminTable && !adminTable.querySelector('[data-teacher-shift]')) {
      const header = document.createElement('th');
      header.dataset.teacherShift = 'true';
      header.textContent = 'Jornada';
      adminTable.tHead?.rows[0].insertBefore(header, adminTable.tHead.rows[0].lastElementChild);
      adminTable.tBodies[0].rows.forEach((row, index) => {
        const cell = row.insertCell(row.cells.length - 1);
        cell.textContent = ['Ambas jornadas', 'Matutino', 'Vespertino'][index] || 'Matutino';
        const deleteButton = document.createElement('button');
        deleteButton.className = 'btn btn-danger btn-small';
        deleteButton.dataset.confirmAction = '¿Eliminar a este docente?';
        deleteButton.textContent = 'Eliminar';
        cell.append(' ', deleteButton);
      });
    }
  }
  const nav = document.querySelector('.nav-list');
  if (nav && !nav.querySelector('a[href="#docentes"]')) nav.insertAdjacentHTML('beforeend', '<a class="nav-link" href="#docentes"><span class="nav-icon">▣</span>Docentes</a>');
  const teacherForm = document.querySelector('#teacherModal form');
  teacherForm?.addEventListener('click', event => {
    if (event.target.closest('[data-add-assignment]')) teacherForm.querySelector('.assignment-list').insertAdjacentHTML('beforeend', teacherAssignmentMarkup());
    const removeButton = event.target.closest('[data-remove-assignment]');
    if (removeButton) {
      const list = removeButton.closest('.assignment-list');
      if (list.children.length > 1) removeButton.closest('.teacher-assignment').remove();
      else showToast('El docente debe conservar al menos una materia.', 'warning');
    }
  });
}

function studentFormMarkup() {
  const programs = catalogPrograms();
  const programOptions = programs.map(program => `<option value="${program.id}">${program.name}</option>`).join('');
  const fallbackSections = ['A', 'B'].map(section => `<option value="demo-${section}">${section}</option>`).join('');
  return `<label class="full-field">Nombre completo<input required name="fullName" placeholder="Nombre y apellidos"></label>
    <label>NIE<input required name="nie" placeholder="20260113"></label>
    <label>Programa académico<select required name="program_id" data-program-select><option value="">Selecciona un programa</option>${programOptions}</select></label>
    <label>Año académico<select required name="academic_year_id" data-year-select><option value="">Selecciona un año</option></select></label>
    <label>Sección<select required name="section_id" data-section-select><option value="">Selecciona una sección</option>${fallbackSections}</select></label>
    <label>Jornada<select required name="shift" data-shift-select><option>Matutino</option><option>Vespertino</option></select></label>
    <label>Correo<input required type="email" name="email" placeholder="estudiante@cefram.edu.sv"></label>
    <label>Contraseña de acceso<div class="password-field"><input required minlength="8" type="password" name="studentPassword" placeholder="Mínimo 8 caracteres"><button type="button" data-toggle-password aria-label="Mostrar contraseña">Ver</button></div><small>Se enviará a Supabase Auth; no se guardará en la base de datos.</small></label>
    <label class="full-field photo-upload-field">Fotografía del estudiante<input type="file" name="photo" data-student-create-photo accept="image/jpeg,image/png,image/webp"><small>JPG, PNG o WEBP · máximo 5 MB</small><span class="photo-frame photo-small" data-student-create-frame><span>AV</span><img data-student-create-preview alt="Vista previa"></span></label>
    <div class="modal-actions full-field"><button type="button" class="btn btn-secondary" data-close-modal="studentModal">Cancelar</button><button class="btn btn-primary">Guardar estudiante</button></div>`;
}

function ensureStudentModal() {
  if (!['editor', 'administrador'].includes(document.body.dataset.page)) return;
  let modal = document.getElementById('studentModal');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'studentModal';
    modal.className = 'modal';
    modal.setAttribute('aria-hidden', 'true');
    modal.innerHTML = '<div class="modal-backdrop"></div><div class="modal-box"><button class="modal-close" data-close-modal="studentModal">×</button><h2>Agregar estudiante</h2><p>Completa la información operativa del nuevo registro.</p><form class="modal-form" data-demo-form="Estudiante guardado correctamente."></form></div>';
    document.body.appendChild(modal);
  }
  const form = modal.querySelector('form');
  form.innerHTML = studentFormMarkup();
  const studentTitle = document.querySelector('#estudiantes')?.querySelector('h2')?.parentElement;
  if (document.body.dataset.page === 'administrador' && studentTitle && !studentTitle.querySelector('[data-modal="studentModal"]')) {
    const addButton = document.createElement('button');
    addButton.className = 'btn btn-primary';
    addButton.dataset.modal = 'studentModal';
    addButton.textContent = '＋ Agregar estudiante';
    studentTitle.appendChild(addButton);
  }
  const programSelect = form.querySelector('[data-program-select]');
  const yearSelect = form.querySelector('[data-year-select]');
  const sectionSelect = form.querySelector('[data-section-select]');
  const shiftSelect = form.querySelector('[data-shift-select]');
  const fallbackSections = ['A', 'B'].map(section => `<option value="demo-${section}">${section}</option>`).join('');
  const updateYears = () => {
    const program = catalogPrograms().find(item => item.id === programSelect.value);
    const years = catalogs.years.filter(year => year.program_id === program?.id && year.active !== false);
    const count = years.length || Number(program?.duration_years) || 0;
    yearSelect.innerHTML = '<option value="">Selecciona un año</option>' + (years.length ? years.map(year => `<option value="${year.id}">${year.name || `${year.number}° Año`}</option>`).join('') : Array.from({ length: count }, (_, index) => `<option value="demo-year-${index + 1}">${index + 1}° Año</option>`).join(''));
    sectionSelect.innerHTML = '<option value="">Selecciona una sección</option>' + fallbackSections;
  };
  const updateSections = () => {
    const sections = catalogSections(programSelect.value, yearSelect.value);
    if (sections.length) sectionSelect.innerHTML = '<option value="">Selecciona una sección</option>' + sections.map(section => `<option value="${section.id}">${section.name || section.code}</option>`).join('');
    const selected = sections[0];
    if (selected?.shift) shiftSelect.innerHTML = `<option>${selected.shift}</option>`;
  };
  programSelect.addEventListener('change', updateYears);
  yearSelect.addEventListener('change', updateSections);
  const createPhotoInput = form.querySelector('[data-student-create-photo]');
  const createPhotoPreview = form.querySelector('[data-student-create-preview]');
  createPhotoInput.addEventListener('change', () => {
    if (previewStudentPhoto(createPhotoInput.files[0], createPhotoPreview)) {
      form.querySelector('[data-student-create-frame]').classList.add('has-photo');
      showToast('Vista previa de fotografía lista.', 'success');
    }
  });
  updateYears();
}

function ensureAdminUserCredentials() {
  if (document.body.dataset.page !== 'administrador') return;
  const form = document.querySelector('#userModal form');
  if (!form || form.querySelector('[name="userPassword"]')) return;
  const emailField = form.querySelector('input[type="email"]')?.closest('label');
  if (!emailField) return;
  emailField.insertAdjacentHTML('afterend', '<label>Contraseña de acceso<div class="password-field"><input required minlength="8" type="password" name="userPassword" placeholder="Mínimo 8 caracteres"><button type="button" data-toggle-password aria-label="Mostrar contraseña">Ver</button></div><small>Solo se enviará a Supabase Auth.</small></label>');
}

function scheduleMarkup() {
  const grades = catalogs.programs.length ? catalogs.programs.flatMap(program => {
    const years = catalogs.years.filter(year => year.program_id === program.id && year.active !== false);
    return years.map(year => `${program.name} · ${year.name || `${year.number}° Año`}`);
  }) : (supabaseConfigured ? [] : ['7° Grado', '8° Grado', '9° Grado', '1° Año', '2° Año', '3° Año']);
  const registeredSections = getRegisteredSections();
  const readOnly = document.body.dataset.page === 'editor';
  const rows = grades.flatMap(grade => registeredSections.map((section, index) => scheduleRow(grade, section, index, readOnly))).join('');
  return `<div class="panel-header"><div><h3>Horarios por grado y sección</h3><p>${readOnly ? 'Consulta de horarios registrados. Solo el administrador puede modificarlos.' : 'Cada grupo puede tener entrada, tardanza y salida diferentes.'}</p></div>${readOnly ? '<span class="badge badge-neutral">Solo consulta</span>' : '<button class="btn btn-secondary btn-small" data-add-section>＋ Agregar sección</button>'}</div>
    <div class="filters"><div class="field"><label for="schedule-grade-filter">Filtrar grado</label><select id="schedule-grade-filter" data-schedule-grade-filter><option value="all">Todos los grados</option>${grades.map(grade => `<option>${grade}</option>`).join('')}</select></div></div>
    <div class="table-wrap"><table data-schedule-table><thead><tr><th>Grado</th><th>Sección</th><th>Turno</th><th>Hora de entrada</th><th>Límite de tardanza</th><th>Hora de salida</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

function getRegisteredSections() {
  if (catalogs.sections.length) return [...new Set(catalogs.sections.filter(section => section.active !== false).map(section => section.name || section.code))].sort();
  if (supabaseConfigured) return [];
  const fromStudents = [...new Set(students.map(student => student[2]))];
  try {
    const saved = JSON.parse(localStorage.getItem('biocodeRegisteredSections') || '[]');
    return [...new Set([...fromStudents, ...saved])].sort();
  } catch {
    return fromStudents.sort();
  }
}

function saveRegisteredSection(section) {
  if (supabaseConfigured) return;
  const sections = getRegisteredSections();
  if (!sections.includes(section)) sections.push(section);
  try {
    localStorage.setItem('biocodeRegisteredSections', JSON.stringify(sections.sort()));
  } catch {
    // TODO: Persistir secciones en Supabase Database con RLS cuando exista autenticación.
  }
}

function scheduleRow(grade, section, index = 0, readOnly = false) {
  const entries = ['07:00', '07:05', '07:10', '07:15', '07:20'];
  const lateLimits = ['07:20', '07:25', '07:30', '07:35', '07:40'];
  const exits = ['13:00', '13:05', '13:10', '13:15', '13:20'];
  const isBasic = /^(7|8|9)° Grado/.test(grade);
  const entry = isBasic ? '07:00' : entries[index] || '07:00';
  const late = isBasic ? '07:20' : lateLimits[index] || '07:20';
  const exit = isBasic ? '11:45' : exits[index] || '13:00';
  const key = `${grade}-${section}`;
  const disabled = readOnly ? ' disabled' : '';
  const action = readOnly ? '<span class="badge badge-neutral">Registrado</span>' : `<button class="btn btn-primary btn-small" data-save-schedule="${key}">Guardar</button>`;
  return `<tr data-schedule-grade="${grade}" data-schedule-section="${section}"><td><strong>${grade}</strong></td><td><strong>Sección ${section}</strong></td><td><span class="badge badge-neutral">${isBasic ? 'Matutino' : 'Matutino / Vespertino'}</span></td><td><input type="time" value="${entry}" aria-label="Entrada ${key}"${disabled}></td><td><input type="time" value="${late}" aria-label="Tardanza ${key}"${disabled}></td><td><input type="time" value="${exit}" aria-label="Salida ${key}"${disabled}></td><td>${action}</td></tr>`;
}

function ensureScheduleManager() {
  if (!['editor', 'administrador'].includes(document.body.dataset.page)) return;
  if (document.body.dataset.page === 'administrador') {
    document.querySelectorAll('#secciones ~ .grid article').forEach(article => {
      if (article.textContent.includes('Horarios globales')) article.remove();
    });
  }
  let section = document.getElementById('horarios');
  if (!section) {
    section = document.createElement('div');
    section.id = 'horarios';
    section.className = 'section-title';
    section.innerHTML = '<h2>Horarios</h2><p>Configuración global por sección</p>';
    document.querySelector('#dispositivos')?.before(section);
  }
  let panel = section.nextElementSibling;
  if (!panel || !panel.querySelector('[data-schedule-table]')) {
    panel = document.createElement('div');
    panel.className = 'card panel';
    panel.innerHTML = scheduleMarkup();
    if (section.nextElementSibling?.classList.contains('card')) section.nextElementSibling.replaceWith(panel);
    else section.after(panel);
  }
  panel.querySelector('[data-add-section]')?.addEventListener('click', () => {
    const tbody = panel.querySelector('tbody');
    const existing = [...new Set([...tbody.querySelectorAll('[data-schedule-section]')].map(row => row.dataset.scheduleSection))];
    const next = String.fromCharCode(65 + existing.length);
    const grades = ['7° Grado', '8° Grado', '9° Grado', '1° Año', '2° Año', '3° Año'];
    saveRegisteredSection(next);
    tbody.insertAdjacentHTML('beforeend', grades.map(grade => scheduleRow(grade, next, existing.length, false)).join(''));
    tbody.querySelectorAll(`[data-save-schedule$="-${next}"]`).forEach(button => button.addEventListener('click', () => showToast(`Horario de ${button.dataset.saveSchedule} guardado.`, 'success')));
    showToast(`Sección ${next} agregada para todos los grados.`, 'success');
  });
  panel.querySelectorAll('[data-save-schedule]').forEach(button => button.addEventListener('click', () => showToast(`Horario de la sección ${button.dataset.saveSchedule} guardado.`, 'success')));
  panel.querySelector('[data-schedule-grade-filter]')?.addEventListener('change', event => {
    panel.querySelectorAll('[data-schedule-table] tbody tr').forEach(row => {
      row.hidden = event.target.value !== 'all' && row.dataset.scheduleGrade !== event.target.value;
    });
  });
}

function openModal(id) {
  const modal = document.getElementById(id);
  if (!modal) return;
  modal.classList.add('open');
  modal.setAttribute('aria-hidden', 'false');
}

function closeModal(id) {
  const modal = document.getElementById(id);
  if (!modal) return;
  modal.classList.remove('open');
  modal.setAttribute('aria-hidden', 'true');
}

function showToast(message, type = 'info') {
  let stack = document.querySelector('.toast-stack');
  if (!stack) {
    stack = document.createElement('div');
    stack.className = 'toast-stack';
    document.body.appendChild(stack);
  }
  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  toast.textContent = message;
  stack.appendChild(toast);
  window.setTimeout(() => toast.remove(), 3600);
}

function validatePhoto(file) {
  if (!file) return { valid: false, message: 'Selecciona una fotografía.' };
  if (!allowedPhotoTypes.includes(file.type)) return { valid: false, message: 'Formato no permitido. Utiliza JPG, PNG o WEBP.' };
  if (file.size > photoMaxBytes) return { valid: false, message: 'La fotografía supera el tamaño máximo permitido de 5 MB.' };
  return { valid: true };
}

function previewStudentPhoto(file, target) {
  const validation = validatePhoto(file);
  if (!validation.valid) {
    showToast(validation.message, 'error');
    return false;
  }
  const reader = new FileReader();
  reader.addEventListener('load', () => {
    target.src = reader.result;
    target.classList.add('has-photo');
    target.closest('[data-photo-frame]')?.classList.add('has-photo');
  });
  reader.readAsDataURL(file);
  return true;
}

async function removeStudentPhoto(studentId, target) {
  if (!supabaseClient) {
    showToast('Supabase no está configurado.', 'error');
    return;
  }

  try {
    const { data: student, error: studentError } = await supabaseClient
      .from('students')
      .select('photo_url')
      .eq('nie', studentId)
      .maybeSingle();

    if (studentError) {
      console.error(studentError);
      showToast('No se pudo consultar la fotografía.', 'error');
      return;
    }

    if (student?.photo_url) {
      const marker = `/storage/v1/object/public/${STUDENT_PHOTOS_BUCKET}/`;
      const index = student.photo_url.indexOf(marker);

      if (index !== -1) {
        const filePath = decodeURIComponent(student.photo_url.substring(index + marker.length));
        const { error: removeError } = await supabaseClient.storage
          .from(STUDENT_PHOTOS_BUCKET)
          .remove([filePath]);

        if (removeError) {
          console.error('Error eliminando archivo:', removeError);
          showToast('No se pudo eliminar la fotografía.', 'error');
          return;
        }
      }
    }

    const { error: updateError } = await supabaseClient
      .from('students')
      .update({ photo_url: null })
      .eq('nie', studentId);

    if (updateError) {
      console.error(updateError);
      showToast('No se pudo actualizar el estudiante.', 'error');
      return;
    }

    photoState.delete(studentId);
    if (target) {
      target.removeAttribute('src');
      target.classList.remove('has-photo');
    }
    document.querySelectorAll(`[data-student-photo-frame="${studentId}"]`).forEach(frame => {
      frame.classList.remove('has-photo');
      frame.querySelector('img')?.removeAttribute('src');
    });
    showToast('Fotografía eliminada correctamente.', 'success');
  } catch (error) {
    console.error(error);
    showToast('Ocurrió un error al eliminar la fotografía.', 'error');
  }
}

function openPhotoUploader(studentId) {
  const input = document.querySelector(`[data-photo-input="${studentId}"]`);
  input?.click();
}

async function uploadStudentPhoto(studentId, file) {
  if (!supabaseClient) {
    showToast('Supabase no está configurado.', 'error');
    return false;
  }

  const validation = validatePhoto(file);
  if (!validation.valid) {
    showToast(validation.message, 'error');
    return false;
  }

  try {
    showToast('Subiendo fotografía...', 'info');

    const extension = file.name.split('.').pop().toLowerCase();
    const filePath = `${studentId}/profile.${extension}`;
    const { error: uploadError } = await supabaseClient.storage
      .from(STUDENT_PHOTOS_BUCKET)
      .upload(filePath, file, {
        cacheControl: '3600',
        upsert: true,
        contentType: file.type
      });

    if (uploadError) {
      console.error('Error subiendo fotografía:', uploadError);
      showToast(`No se pudo subir la fotografía: ${uploadError.message}`, 'error');
      return false;
    }

    const { data: publicUrlData } = supabaseClient.storage
      .from(STUDENT_PHOTOS_BUCKET)
      .getPublicUrl(filePath);
    const photoURL = publicUrlData?.publicUrl;

    if (!photoURL) {
      showToast('La fotografía se subió, pero no se pudo obtener su URL.', 'error');
      return false;
    }

    const { error: databaseError } = await supabaseClient
      .from('students')
      .update({ photo_url: photoURL })
      .eq('nie', studentId);

    if (databaseError) {
      console.error('Error guardando photo_url:', databaseError);
      showToast(`La foto se subió, pero no se pudo guardar en estudiantes: ${databaseError.message}`, 'error');
      return false;
    }

    photoState.set(studentId, { file, url: photoURL });
    document.querySelectorAll(`[data-student-photo-frame="${studentId}"]`).forEach(frame => {
      let image = frame.querySelector('img');
      if (!image) {
        image = document.createElement('img');
        frame.appendChild(image);
      }
      image.src = photoURL;
      image.alt = 'Fotografía del estudiante';
      frame.classList.add('has-photo');
    });

    const preview = document.querySelector('#photoModal [data-photo-preview]');
    if (preview) {
      preview.src = photoURL;
      preview.classList.add('has-photo');
    }

    showToast('Fotografía guardada correctamente.', 'success');
    return true;
  } catch (error) {
    console.error('Error inesperado:', error);
    showToast('Ocurrió un error al subir la fotografía.', 'error');
    return false;
  }
}

function photoFrame(student, size = 'small') {
  const [name, nie] = student;
  const photoURL = student[6] || null;
  const localPhoto = photoState.get(nie)?.url;
  const source = localPhoto || photoURL;
  return `<span class="photo-frame photo-${size}" data-photo-frame data-student-photo-frame="${nie}">${source ? `<img src="${source}" alt="Fotografía de ${name}">` : `<span>${initials(name)}</span>`}</span>`;
}

function photoManagerMarkup() {
  return `<div class="modal" id="photoModal" aria-hidden="true"><div class="modal-backdrop"></div><div class="modal-box photo-modal-box"><button class="modal-close" data-close-modal="photoModal">×</button><h2>Perfil del estudiante</h2><p data-photo-student-details>Fotografía del estudiante</p><div class="photo-manager"><div class="photo-frame photo-large" data-photo-frame><span data-photo-initials>AV</span><img data-photo-preview alt="Vista previa de la fotografía"></div><input class="visually-hidden" type="file" accept="image/jpeg,image/png,image/webp" data-photo-input><div class="photo-manager-actions"><button type="button" class="btn btn-primary" data-photo-upload>Cargar fotografía</button><button type="button" class="btn btn-secondary" data-photo-change>Cambiar fotografía</button><button type="button" class="btn btn-danger" data-photo-remove>Eliminar fotografía</button></div></div><div class="notice">ⓘ <span>Máximo 5 MB. Formatos: JPG, PNG o WEBP.</span></div></div></div>`;
}

function ensurePhotoManager() {
  const page = document.body.dataset.page;
  if (['editor', 'administrador'].includes(page) && !document.getElementById('photoModal')) document.body.insertAdjacentHTML('beforeend', photoManagerMarkup());
  if (page === 'usuario') {
    const profile = document.querySelector('#perfil');
    // TODO: En producción el QR usará un identificador/token seguro generado por el backend.
    if (profile && !document.getElementById('digitalCard')) profile.insertAdjacentHTML('afterend', `<article class="card digital-card" id="digitalCard"><div class="digital-card-brand">CENTRO ESCOLAR GENERAL FRANCISCO MORAZÁN <span>CARNET ESTUDIANTIL DIGITAL</span></div><div class="digital-card-photo">${photoFrame(students[0], 'card')}</div><h3>ALEJANDRO VELASCO</h3><p>NIE: 20260101</p><div class="digital-card-details"><strong>2° Técnico</strong><span>Desarrollo de Software</span><span>Sección A · Matutino</span></div><span class="badge badge-connected">Estudiante activo</span><div class="digital-qr"><strong>▦ ▦<br>▦ ▦</strong><small>QR PERSONAL</small></div><button class="btn btn-primary digital-qr-button" type="button" data-open-student-qr>▦ Mostrar QR para escanear</button></article>`);
    if (profile && !document.getElementById('studentQrModal')) document.body.insertAdjacentHTML('beforeend', `<div class="student-qr-modal" id="studentQrModal" aria-hidden="true"><div class="student-qr-backdrop" data-close-student-qr></div><div class="student-qr-panel"><button class="modal-close" data-close-student-qr aria-label="Cerrar QR">×</button><span class="eyebrow">CENTRO ESCOLAR GENERAL FRANCISCO MORAZÁN</span><h2>QR del carnet</h2><p>Presenta este código frente al lector.</p><div class="full-qr-code" aria-label="Código QR del estudiante"><i></i><i></i><i></i><i></i><b>BC</b></div><strong class="qr-token-label">Identificador del estudiante</strong><small class="qr-token">BIOCODE:STUDENT:20260101</small><p class="qr-safe-note">El lector utilizará posteriormente un token seguro generado por el backend.</p></div></div>`);
    // TODO: El backend debe autorizar únicamente el studentId asociado al UID autenticado.
  }
}

function bindPhotoControls() {
  document.querySelectorAll('[data-photo-student]').forEach(button => button.addEventListener('click', () => {
    const student = students.find(item => item[1] === button.dataset.photoStudent);
    const modal = document.getElementById('photoModal');
    if (!student || !modal) return;
    modal.dataset.studentId = student[1];
    modal.querySelector('[data-photo-student-details]').textContent = `${student[0]} · NIE: ${student[1]}`;
    modal.querySelector('[data-photo-initials]').textContent = initials(student[0]);
    modal.querySelector('[data-photo-preview]').removeAttribute('src');
    openModal('photoModal');
  }));
  const modal = document.getElementById('photoModal');
  if (!modal) return;
  const input = modal.querySelector('[data-photo-input]');
  const preview = modal.querySelector('[data-photo-preview]');
  modal.querySelector('[data-photo-upload]').addEventListener('click', () => input.click());
  modal.querySelector('[data-photo-change]').addEventListener('click', () => input.click());
  input.addEventListener('change', async () => {
    const file = input.files[0];
    if (previewStudentPhoto(file, preview)) await uploadStudentPhoto(modal.dataset.studentId, file);
  });
  modal.querySelector('[data-photo-remove]').addEventListener('click', async () => {
    await removeStudentPhoto(modal.dataset.studentId, preview);
  });
}

function bindStudentQr() {
  const modal = document.getElementById('studentQrModal');
  document.querySelector('[data-open-student-qr]')?.addEventListener('click', () => {
    modal?.classList.add('open');
    modal?.setAttribute('aria-hidden', 'false');
  });
  document.querySelectorAll('[data-close-student-qr]').forEach(button => button.addEventListener('click', () => {
    modal?.classList.remove('open');
    modal?.setAttribute('aria-hidden', 'true');
  }));
}

function statusBadge(status) {
  return `<span class="badge badge-${status}">${statusLabels[status]}</span>`;
}

function initials(name) {
  return name.split(' ').slice(0, 2).map(word => word[0]).join('');
}

function studentRow(student, managed = false, attendanceEditable = false) {
  const [name, nie, section, status, time, method] = student;
  const isTeacherView = document.body.dataset.page === 'docente';
  const personVisual = isTeacherView ? '' : photoFrame(student);
  const photoAction = managed ? `<button class="btn btn-secondary btn-small" data-photo-student="${nie}">Foto</button>` : '';
  const canDelete = document.body.dataset.page === 'administrador';
  const actions = attendanceEditable
    ? '<span class="badge badge-neutral">Edición de asistencia</span>'
    : managed
    ? `${photoAction} <button class="btn btn-secondary btn-small" data-action="edit-student" data-name="${name}">Editar</button>${canDelete ? ' <button class="btn btn-danger btn-small" data-confirm-action="¿Eliminar a este estudiante?">Eliminar</button>' : ''}`
    : `<button class="btn btn-secondary btn-small" data-action="view-student" data-name="${name}">Ver ficha</button>`;
  const attendanceAction = attendanceEditable ? `<select class="attendance-status-select" data-attendance-select="${nie}" aria-label="Estado de ${name}"><option value="present"${status === 'present' ? ' selected' : ''}>Presente</option><option value="late"${status === 'late' ? ' selected' : ''}>Tarde</option><option value="absent"${status === 'absent' ? ' selected' : ''}>Ausente</option><option value="justified"${status === 'justified' ? ' selected' : ''}>Falta justificada</option></select> <button class="btn btn-secondary btn-small" data-save-attendance="${nie}">Guardar</button>` : '';
  return `<tr data-student="${name.toLowerCase()}" data-nie="${nie}" data-section="${section}">
    <td><div class="person">${personVisual}<div><strong>${name}</strong><small>2° Técnico Desarrollo de Software ${section}</small></div></div></td>
    <td>${nie}</td><td>${time}</td><td data-status-cell>${statusBadge(status)} ${attendanceAction}</td><td>${method}</td>
    <td>${actions}</td>
  </tr>`;
}

function populateRows() {
  document.querySelectorAll('[data-student-table]').forEach(table => {
    const tables = document.querySelectorAll('[data-student-table]');
    const managed = document.body.dataset.page === 'administrador' || (document.body.dataset.page === 'editor' && table === tables[0]);
    const attendanceEditable = document.body.dataset.page === 'editor' && table === tables[tables.length - 1];
    table.querySelector('tbody').innerHTML = students.map(student => studentRow(student, managed, attendanceEditable)).join('');
  });
}

function filterTable(input) {
  const table = document.querySelector(input.dataset.filterTarget);
  if (!table) return;
  const query = input.value.toLowerCase().trim();
  let visible = 0;
  table.querySelectorAll('tbody tr').forEach(row => {
    const matches = !query || row.dataset.student.includes(query) || row.dataset.nie.includes(query);
    row.hidden = !matches;
    if (matches) visible += 1;
  });
  const empty = document.querySelector(input.dataset.emptyTarget);
  if (empty) empty.style.display = visible ? 'none' : 'block';
}

function filterSection(select) {
  const table = document.querySelector(select.dataset.filterTarget);
  if (!table) return;
  table.querySelectorAll('tbody tr').forEach(row => {
    row.hidden = select.value !== 'all' && row.dataset.section !== select.value;
  });
}

function downloadCsv() {
  const rows = [['Estudiante', 'NIE', 'Seccion', 'Estado', 'Hora', 'Metodo'], ...students.map(student => [student[0], student[1], student[2], statusLabels[student[3]], student[4], student[5]])];
  const csv = rows.map(row => row.join(',')).join('\n');
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  link.download = 'biocode-asistencia.csv';
  link.click();
  URL.revokeObjectURL(link.href);
  showToast('Reporte CSV generado correctamente.', 'success');
}

function bindNavigation() {
  const sidebar = document.querySelector('.sidebar');
  document.querySelector('.menu-toggle')?.addEventListener('click', () => {
    sidebar?.classList.toggle('open');
    document.body.classList.toggle('sidebar-open');
  });
  document.querySelectorAll('.nav-link').forEach(link => link.addEventListener('click', () => {
    sidebar?.classList.remove('open');
    document.body.classList.remove('sidebar-open');
  }));
  document.querySelector('[data-logout]')?.addEventListener('click', signOutToIndex);
  document.querySelectorAll('[data-role-link]').forEach(select => {
    select.addEventListener('change', () => {
      const destination = rolePages[select.value];
      if (destination) window.location.href = destination;
    });
  });
}

function bindModals() {
  document.querySelectorAll('[data-modal]').forEach(button => button.addEventListener('click', () => openModal(button.dataset.modal)));
  document.querySelectorAll('[data-close-modal]').forEach(button => button.addEventListener('click', () => closeModal(button.dataset.closeModal)));
  document.querySelectorAll('.modal-backdrop').forEach(backdrop => backdrop.addEventListener('click', () => closeModal(backdrop.closest('.modal').id)));
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') document.querySelectorAll('.modal.open').forEach(modal => closeModal(modal.id));
  });
}

function bindForms() {
  document.querySelector('[data-config-form]')?.addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.currentTarget;
    if (!supabaseClient) {
      showToast('Supabase no está configurado.', 'error');
      return;
    }
    const values = Object.fromEntries(new FormData(form).entries());
    const type = form.dataset.configType;
    const table = type;
    const { error } = await supabaseData.insert(table, values, `create_${type}`, type);
    if (error) {
      showToast(`No se pudo guardar: ${error.message}`, 'error');
      return;
    }
    closeModal('configModal');
    showToast('Registro guardado correctamente.', 'success');
  });
  document.querySelectorAll('[data-demo-form]').forEach(form => form.addEventListener('submit', async event => {
    event.preventDefault();
    if (form.closest('#studentModal') && supabaseClient) {
      const values = Object.fromEntries(new FormData(form).entries());
      const photo = form.elements.photo.files[0];
      const payload = {
        name: values.fullName,
        full_name: values.fullName,
        nie: values.nie,
        program_id: values.program_id,
        academic_year_id: values.academic_year_id,
        section_id: values.section_id,
        shift: values.shift,
        email: values.email,
        status: 'active'
      };
      const { data, error } = await supabaseData.insert('students', payload, 'create_student', 'students');
      if (error) {
        showToast(`No se pudo guardar el estudiante: ${error.message}`, 'error');
        return;
      }
      if (photo && data?.nie) await uploadStudentPhoto(data.nie, photo);
      closeModal(form.closest('.modal')?.id);
      showToast('Estudiante guardado correctamente.', 'success');
      return;
    }
    closeModal(form.closest('.modal')?.id);
    showToast(form.dataset.demoForm, 'success');
    form.reset();
  }));
  document.querySelectorAll('[data-confirm-action]').forEach(button => button.addEventListener('click', () => {
    if (window.confirm(button.dataset.confirmAction)) showToast('Registro eliminado de la vista de demostración.', 'success');
  }));
  document.querySelectorAll('[data-action="view-student"]').forEach(button => button.addEventListener('click', () => showToast(`Ficha de ${button.dataset.name} lista para consultar.`, 'info')));
  document.querySelectorAll('[data-action="edit-student"]').forEach(button => button.addEventListener('click', () => {
    openModal('studentModal');
    showToast(`Editando la ficha de ${button.dataset.name}.`, 'info');
  }));
  const toggleJustifiedAttendance = button => {
    if (document.body.dataset.page !== 'editor') return;
    const student = students.find(item => item[1] === button.dataset.attendanceControl);
    const row = button.closest('tr');
    if (!student || !row) return;
    student[3] = student[3] === 'justified' ? 'absent' : 'justified';
    row.querySelector('[data-status-cell]').innerHTML = `${statusBadge(student[3])} <button class="btn btn-secondary btn-small" data-attendance-control="${student[1]}">${student[3] === 'justified' ? 'Quitar justificación' : 'Justificar'}</button>`;
    row.querySelector('[data-attendance-control]').addEventListener('click', event => toggleJustifiedAttendance(event.currentTarget));
    showToast(student[3] === 'justified' ? 'Asistencia marcada como justificada.' : 'Justificación retirada.', 'success');
  };
  document.querySelectorAll('[data-attendance-control]').forEach(button => button.addEventListener('click', () => toggleJustifiedAttendance(button)));
  const saveAttendance = button => {
    if (document.body.dataset.page !== 'editor') return;
    const student = students.find(item => item[1] === button.dataset.saveAttendance);
    const row = button.closest('tr');
    const select = row?.querySelector('[data-attendance-select]');
    if (!student || !select) return;
    student[3] = select.value;
    row.querySelector('[data-status-cell]').innerHTML = `${statusBadge(student[3])} ${select.outerHTML} <button class="btn btn-secondary btn-small" data-save-attendance="${student[1]}">Guardar</button>`;
    const refreshedSelect = row.querySelector('[data-attendance-select]');
    refreshedSelect.value = student[3];
    row.querySelector('[data-save-attendance]').addEventListener('click', event => saveAttendance(event.currentTarget));
    showToast(`Estado actualizado: ${statusLabels[student[3]]}.`, 'success');
  };
  document.querySelectorAll('[data-save-attendance]').forEach(button => button.addEventListener('click', () => saveAttendance(button)));
  document.querySelector('[data-export-csv]')?.addEventListener('click', downloadCsv);
  document.querySelectorAll('[data-toggle-password]').forEach(button => button.addEventListener('click', () => {
    const input = button.closest('.password-field').querySelector('input');
    input.type = input.type === 'password' ? 'text' : 'password';
    button.textContent = input.type === 'password' ? 'Ver' : 'Ocultar';
  }));
}

function bindAdminDeleteActions() {
  if (document.body.dataset.page !== 'administrador') return;
  document.querySelectorAll('#docentes table tbody tr').forEach(row => {
    const actionCell = row.lastElementChild;
    if (actionCell && !actionCell.querySelector('[data-confirm-action]')) {
      const button = document.createElement('button');
      button.className = 'btn btn-danger btn-small';
      button.dataset.confirmAction = '¿Eliminar a este docente?';
      button.textContent = 'Eliminar';
      button.addEventListener('click', () => {
        if (window.confirm(button.dataset.confirmAction)) showToast('Docente eliminado de la vista de demostración.', 'success');
      });
      actionCell.append(' ', button);
    }
  });
}

function ensureUserAttendanceSummary() {
  if (document.body.dataset.page !== 'usuario') return;
  const statsGrid = document.querySelector('.grid-4');
  if (!statsGrid || statsGrid.querySelector('[data-justified-count]')) return;
  const count = students.filter(student => student[3] === 'justified').length;
  statsGrid.insertAdjacentHTML('beforeend', `<article class="card stat-card reveal"><span class="stat-icon">!</span><div class="stat-label">Faltas justificadas</div><div class="stat-value" data-justified-count>${count}</div><div class="stat-meta" style="color:var(--blue,#4967a8)">Con respaldo registrado</div></article>`);
}

function ensureAdminConfigurationPanels() {
  if (document.body.dataset.page !== 'administrador' || document.getElementById('academicConfig')) return;
  const anchor = document.querySelector('#horarios') || document.querySelector('#secciones');
  if (!anchor) return;
  const programs = catalogPrograms();
  const subjects = catalogSubjects();
  const sections = catalogs.sections.length ? catalogs.sections : [];
  const yearsFor = program => catalogs.years.filter(year => year.program_id === program.id && year.active !== false);
  const programRows = programs.map(program => `<tr><td>${program.name}</td><td>${program.duration_years || program.durationYears || '-'}</td><td><span class="badge badge-connected">${program.active === false ? 'Inactivo' : 'Activo'}</span></td><td><button class="btn btn-secondary btn-small" data-config-edit="programs" data-id="${program.id}">Editar</button></td></tr>`).join('');
  const subjectRows = subjects.map(subject => `<tr><td>${subject.name}</td><td>${subject.type || 'Asignatura'}</td><td>${subject.code || '-'}</td><td><span class="badge badge-connected">${subject.active === false ? 'Inactivo' : 'Activo'}</span></td><td><button class="btn btn-secondary btn-small" data-config-edit="subjects" data-id="${subject.id}">Editar</button></td></tr>`).join('');
  const sectionRows = sections.map(section => `<tr><td>${section.program_name || section.program_id || '-'}</td><td>${section.academic_year_name || section.academic_year_id || '-'}</td><td>${section.name || section.code}</td><td>${section.shift || '-'}</td><td><span class="badge badge-connected">${section.active === false ? 'Inactiva' : 'Activa'}</span></td></tr>`).join('');
  const wrapper = document.createElement('div');
  wrapper.id = 'academicConfig';
  wrapper.innerHTML = `<div class="section-title" id="programas-academicos"><h2>Programas académicos</h2><button class="btn btn-primary" data-open-config="programs">＋ Crear programa</button></div><div class="card panel"><div class="table-wrap"><table><thead><tr><th>Programa</th><th>Años</th><th>Estado</th><th></th></tr></thead><tbody>${programRows}</tbody></table></div></div><div class="section-title" id="materias-admin"><h2>Materias</h2><button class="btn btn-primary" data-open-config="subjects">＋ Crear materia</button></div><div class="card panel"><div class="table-wrap"><table><thead><tr><th>Materia</th><th>Tipo</th><th>Código</th><th>Estado</th><th></th></tr></thead><tbody>${subjectRows}</tbody></table></div></div><div class="section-title" id="secciones-admin"><h2>Secciones registradas</h2><button class="btn btn-primary" data-open-config="sections">＋ Crear sección</button></div><div class="card panel"><div class="table-wrap"><table><thead><tr><th>Programa</th><th>Año</th><th>Sección</th><th>Jornada</th><th>Estado</th></tr></thead><tbody>${sectionRows || '<tr><td colspan="5">No hay secciones cargadas desde Supabase.</td></tr>'}</tbody></table></div></div>`;
  anchor.before(wrapper);
  document.querySelector('.nav-list')?.insertAdjacentHTML('beforeend', '<a class="nav-link" href="#programas-academicos"><span class="nav-icon">▤</span>Programas y materias</a>');
  const modal = document.createElement('div');
  modal.id = 'configModal';
  modal.className = 'modal';
  modal.innerHTML = '<div class="modal-backdrop"></div><div class="modal-box"><button class="modal-close" data-close-modal="configModal">×</button><h2 data-config-title>Configuración</h2><p>Los registros se guardan en Supabase Database.</p><form class="modal-form" data-config-form></form></div>';
  document.body.appendChild(modal);
  document.querySelectorAll('[data-open-config]').forEach(button => button.addEventListener('click', () => {
    const type = button.dataset.openConfig;
    const form = document.querySelector('[data-config-form]');
    document.querySelector('[data-config-title]').textContent = type === 'programs' ? 'Crear programa académico' : type === 'subjects' ? 'Crear materia' : 'Crear sección';
    form.dataset.configType = type;
    form.innerHTML = type === 'programs' ? '<label class="full-field">Nombre<input required name="name"></label><label>Duración en años<input required min="1" type="number" name="duration_years"></label><div class="modal-actions full-field"><button class="btn btn-primary">Guardar programa</button></div>' : type === 'subjects' ? '<label class="full-field">Nombre<input required name="name"></label><label>Tipo<select name="type"><option>Asignatura</option><option>Módulo</option><option>Área</option><option>Taller</option><option>Salud</option><option>Otro</option></select></label><label>Código<input name="code"></label><label class="full-field">Descripción<textarea name="description"></textarea></label><div class="modal-actions full-field"><button class="btn btn-primary">Guardar materia</button></div>' : `<label>Programa<select required name="program_id">${programs.map(program => `<option value="${program.id}">${program.name}</option>`).join('')}</select></label><label>Año<select required name="academic_year_id"><option value="">Selecciona año</option>${programs.flatMap(program => yearsFor(program).map(year => `<option value="${year.id}">${program.name} · ${year.name || year.number}</option>`)).join('')}</select></label><label>Sección<input required name="name" maxlength="3"></label><label>Jornada<select name="shift"><option>Matutino</option><option>Vespertino</option><option>Ambas jornadas</option></select></label><div class="modal-actions full-field"><button class="btn btn-primary">Guardar sección</button></div>`;
    openModal('configModal');
  }));
}

function bindFilters() {
  document.querySelectorAll('[data-filter-target]').forEach(control => {
    if (control.dataset.filterType === 'section') control.addEventListener('change', () => filterSection(control));
    else control.addEventListener('input', () => filterTable(control));
  });
}

async function hydrateSupabaseData(page) {
  if (!supabaseConfigured) return;
  await supabaseData.loadCatalogs();
  await supabaseData.loadStudents();
  if (page === 'docente' || page === 'editor' || page === 'administrador') await supabaseData.loadAttendance();
}

function showSupabaseUnavailable(page) {
  if (page === 'login') {
    document.querySelector('[data-system-status]')?.replaceChildren(document.createTextNode('Supabase no está configurado. El sistema no puede continuar.'));
    document.querySelector('#googleLoginBtn')?.setAttribute('disabled', 'true');
    document.querySelector('#passwordLoginForm button[type="submit"]')?.setAttribute('disabled', 'true');
    return;
  }
  const message = document.createElement('main');
  message.className = 'login-page';
  message.innerHTML = '<section class="login-layout"><div class="login-panel"><span class="eyebrow">BIOCODE ATTENDANCE</span><h1>Supabase no está configurado.</h1><p>El sistema no puede continuar. Configura la Publishable Key y el dominio institucional en window.__BIOCODE_CONFIG__.</p><a class="btn btn-primary" href="index.html">Volver al acceso</a></div></section>';
  document.body.replaceChildren(message);
}

async function initPage() {
  const page = document.body.dataset.page;
  if (!page) return;
  [...document.body.childNodes].forEach(node => {
    if (node.nodeType === Node.TEXT_NODE && node.textContent.trim() === '+') node.remove();
  });
  await ensureSupabaseClient();
  if (!supabaseConfigured) {
    showSupabaseUnavailable(page);
    return;
  }
  await hydrateSupabaseData(page);
  await protectInternalPage();
  ensureStudentModal();
  ensureAdminUserCredentials();
  ensureTeacherManager();
  ensureScheduleManager();
  ensureAdminConfigurationPanels();
  ensurePhotoManager();
  ensureUserAttendanceSummary();
  populateRows();
  bindNavigation();
  bindModals();
  bindForms();
  bindAdminDeleteActions();
  bindFilters();
  bindPhotoControls();
  bindStudentQr();
  document.querySelectorAll('[data-action="simulate"]').forEach(button => button.addEventListener('click', () => showToast(button.dataset.message || 'Accion simulada correctamente.', 'success')));
  if (page === 'login') {
    const systemStatus = document.querySelector('[data-system-status]');
    if (systemStatus) systemStatus.textContent = supabaseClient ? 'Sistema listo' : 'Modo demostración';
    document.querySelector('#googleLoginBtn')?.addEventListener('click', loginWithGoogle);
    document.querySelector('#passwordLoginForm')?.addEventListener('submit', event => {
      event.preventDefault();
      const form = event.currentTarget;
      loginWithPassword(form.elements.email.value, form.elements.password.value);
      form.reset();
    });
    document.querySelector('[data-demo-login]')?.addEventListener('click', () => showToast('Modo demostración activo. Supabase todavía no está configurado.', 'info'));
    checkSupabaseSession();
  }
}

// Esta navegacion entre roles es solo demostrativa; luego sera reemplazada por autenticacion real y permisos del backend.
document.addEventListener('DOMContentLoaded', initPage);
