export const STUDENT_MATRIX_CSV_PATH = '/data/student_levels_matrix.csv';

export const STUDENT_LEVEL_KEYS = [
  'basit_islemler',
  'k_kardes_toplama',
  'k_kardes_cikarma',
  'k_kardes_karisik',
  'b_kardes_toplama',
  'b_kardes_cikarma',
  'b_kardes_karisik',
  'boncuk_kurali_karisik',
  'boncuk_kurali'
];

const RAW_CACHE_KEY = 'aren_student_levels_csv_raw';
const DATA_CACHE_KEY = 'aren_student_levels_data';
const UPDATED_AT_CACHE_KEY = 'aren_student_levels_updated_at';

export const normalizeLoginName = (value) => String(value || '').trim().toLowerCase();

const parseCsvRows = (csvText) => {
  const rows = [];
  let row = [];
  let value = '';
  let inQuotes = false;

  for (let index = 0; index < csvText.length; index += 1) {
    const char = csvText[index];
    const nextChar = csvText[index + 1];

    if (char === '"') {
      if (inQuotes && nextChar === '"') {
        value += '"';
        index += 1;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }

    if (char === ',' && !inQuotes) {
      row.push(value);
      value = '';
      continue;
    }

    if ((char === '\n' || char === '\r') && !inQuotes) {
      if (char === '\r' && nextChar === '\n') index += 1;
      row.push(value);
      if (row.some((cell) => String(cell).trim() !== '')) rows.push(row);
      row = [];
      value = '';
      continue;
    }

    value += char;
  }

  row.push(value);
  if (row.some((cell) => String(cell).trim() !== '')) rows.push(row);
  return rows;
};

export const parseStudentMatrixCsv = (csvText) => {
  const rows = parseCsvRows(String(csvText || '').replace(/^\uFEFF/, ''));
  const [headers = [], ...dataRows] = rows;
  const normalizedHeaders = headers.map((header) => String(header || '').trim());

  return dataRows
    .map((row) =>
      normalizedHeaders.reduce((record, header, index) => {
        if (header) record[header] = String(row[index] || '').trim();
        return record;
      }, {})
    )
    .filter((student) => normalizeLoginName(student.login_name) || String(student.student_name || '').trim());
};

const canUseLocalStorage = () => typeof window !== 'undefined' && Boolean(window.localStorage);

const saveStudentDataCache = (rawCsv, students) => {
  if (!canUseLocalStorage()) return;

  try {
    const updatedAt = new Date().toISOString();
    window.localStorage.setItem(RAW_CACHE_KEY, rawCsv);
    window.localStorage.setItem(DATA_CACHE_KEY, JSON.stringify(students));
    window.localStorage.setItem(UPDATED_AT_CACHE_KEY, updatedAt);
  } catch {
    // Local storage can be unavailable in some private browser modes.
  }
};

export const readCachedStudentData = () => {
  if (!canUseLocalStorage()) return null;

  try {
    const rawData = window.localStorage.getItem(DATA_CACHE_KEY);
    const rawCsv = window.localStorage.getItem(RAW_CACHE_KEY) || '';
    const updatedAt = window.localStorage.getItem(UPDATED_AT_CACHE_KEY) || '';

    if (rawData) {
      const students = JSON.parse(rawData);
      if (Array.isArray(students) && students.length > 0) {
        return { students, rawCsv, updatedAt, source: 'cache' };
      }
    }

    if (rawCsv) {
      const students = parseStudentMatrixCsv(rawCsv);
      if (students.length > 0) {
        saveStudentDataCache(rawCsv, students);
        return { students, rawCsv, updatedAt, source: 'cache' };
      }
    }
  } catch {
    return null;
  }

  return null;
};

let studentDataRequest = null;

const fetchLatestStudentData = async () => {
  const response = await fetch(`${STUDENT_MATRIX_CSV_PATH}?v=${Date.now()}`, {
    cache: 'no-store'
  });

  if (!response.ok) {
    throw new Error(`CSV dosyası okunamadı: ${response.status}`);
  }

  const rawCsv = await response.text();
  const students = parseStudentMatrixCsv(rawCsv);

  if (students.length === 0) {
    throw new Error('CSV dosyasında öğrenci verisi bulunamadı.');
  }

  saveStudentDataCache(rawCsv, students);
  return { students, rawCsv, updatedAt: new Date().toISOString(), source: 'network' };
};

export const loadStudentData = async ({ preferFresh = true } = {}) => {
  const cached = readCachedStudentData();
  const isOnline = typeof navigator === 'undefined' ? true : navigator.onLine !== false;

  if (preferFresh && isOnline) {
    if (!studentDataRequest) {
      studentDataRequest = fetchLatestStudentData().finally(() => {
        studentDataRequest = null;
      });
    }

    try {
      return await studentDataRequest;
    } catch {
      if (cached) return { ...cached, source: 'cache' };
    }
  }

  if (cached) return cached;

  const message = isOnline
    ? 'Öğrenci verileri yüklenemedi. Lütfen internet bağlantınızı kontrol edin.'
    : 'İlk kullanım için internet bağlantısı gereklidir.';
  const error = new Error(message);
  error.userMessage = message;
  throw error;
};

export const findStudentByLoginName = async (typedName, options) => {
  const loginName = normalizeLoginName(typedName);
  const data = await loadStudentData(options);
  const row = data.students.find((student) => normalizeLoginName(student.login_name) === loginName);
  return { ...data, row, loginName };
};

export const getStudentDataErrorMessage = (error) =>
  error?.userMessage || 'Öğrenci verileri yüklenemedi. Lütfen internet bağlantınızı kontrol edin.';
