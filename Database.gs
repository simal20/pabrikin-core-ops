const ADMIN_PIN = '2026';
const DB_PREFIX = 'PABRIKIN_DB_V1_';
const DB_SCHEMAS = {
  masterConfig: ['ID', 'Key', 'Value'],
  bomCatalog: ['ID', 'SKU', 'Product', 'Material', 'Quantity', 'Unit', 'Unit_Cost', 'Notes', 'Updated_At'],
  ordersQueue: ['ID', 'Order_No', 'Customer', 'Product', 'Quantity', 'Due_Date', 'Priority', 'Status', 'Material', 'Color', 'Machine', 'Print_Weight_G', 'Success_Weight_G', 'Waste_Weight_G', 'QC_Support_Brim', 'QC_Stringing', 'QC_Sub_Assembly', 'QC_Physical', 'Notes', 'Created_At', 'Updated_At', 'Completed_At'],
  machineLog: ['ID', 'Machine', 'Activity', 'Operator', 'Duration_Minutes', 'Running_Hours', 'Status', 'Notes', 'Logged_At'],
  inventory: ['ID', 'SKU', 'Item', 'Category', 'Unit', 'Stock', 'Min_Stock', 'Location', 'Updated_At'],
  contentPipeline: ['ID', 'Title', 'Channel', 'Content_Type', 'Owner', 'Shoot_Date', 'Status', 'NDA_Status', 'Notes', 'Created_At', 'Updated_At']
};
function getInitialData() {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    initializeDatabase_();
    return {
      config: readCollection_('masterConfig'),
      boms: readCollection_('bomCatalog'),
      orders: readCollection_('ordersQueue'),
      machineLogs: readCollection_('machineLog'),
      inventory: readCollection_('inventory'),
      contentPipeline: readCollection_('contentPipeline'),
      loadedAt: new Date().toISOString()
    };
  } finally {
    lock.releaseLock();
  }
}

function verifyAdminPin(adminPin) {
  return String(adminPin || '') === ADMIN_PIN;
}

function requireAdmin_(adminPin) {
  if (!verifyAdminPin(adminPin)) throw new Error('Akses ditolak. Masukkan PIN admin yang valid.');
}

function createRecord(collection, input, adminPin) {
  requireAdmin_(adminPin);
  validateCollection_(collection);
  validateRecord_(collection, input);
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    initializeDatabase_();
    const record = sanitizeRecord_(collection, input);
    record.ID = Utilities.getUuid();
    if (collection === 'ordersQueue') record.Status = 'Queued';
    const timestamp = new Date().toISOString();
    if (DB_SCHEMAS[collection].indexOf('Created_At') >= 0) record.Created_At = timestamp;
    if (DB_SCHEMAS[collection].indexOf('Updated_At') >= 0) record.Updated_At = timestamp;
    if (DB_SCHEMAS[collection].indexOf('Logged_At') >= 0) record.Logged_At = timestamp;
    writeRecord_(collection, record);
    return { success: true, message: 'Data berhasil ditambahkan.', record: record };
  } finally {
    lock.releaseLock();
  }
}

function updateRecord(collection, id, updates, adminPin) {
  requireAdmin_(adminPin);
  validateCollection_(collection);
  if (!id || !updates || typeof updates !== 'object' || Array.isArray(updates)) throw new Error('Data pembaruan tidak valid.');
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    initializeDatabase_();
    const record = readRecord_(collection, String(id));
    if (!record) throw new Error('Data tidak ditemukan.');
    if (collection === 'ordersQueue' && updates.Status !== undefined && updates.Status !== record.Status) {
      throw new Error('Gunakan aksi Lanjutkan untuk memindahkan tahap production job.');
    }
    const merged = Object.assign({}, record, sanitizeRecord_(collection, updates), { ID: record.ID });
    validateRecord_(collection, merged);
    if (DB_SCHEMAS[collection].indexOf('Updated_At') >= 0) merged.Updated_At = new Date().toISOString();
    if (collection === 'ordersQueue' && merged.Status === 'Handover ke WarePack' && !merged.Completed_At) merged.Completed_At = new Date().toISOString();
    writeRecord_(collection, merged);
    return { success: true, message: 'Data berhasil diperbarui.', record: merged };
  } finally {
    lock.releaseLock();
  }
}

function deleteRecord(collection, id, adminPin) {
  requireAdmin_(adminPin);
  validateCollection_(collection);
  if (!id) throw new Error('ID data wajib diisi.');
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    initializeDatabase_();
    const props = PropertiesService.getScriptProperties();
    const recordKey = recordPropertyKey_(collection, String(id));
    if (!props.getProperty(recordKey)) throw new Error('Data tidak ditemukan.');
    props.deleteProperty(recordKey);
    const ids = readIds_(collection).filter(function (recordId) { return recordId !== String(id); });
    writeIds_(collection, ids);
    return { success: true, message: 'Data berhasil dihapus.' };
  } finally {
    lock.releaseLock();
  }
}

function advanceProductionStatus(orderId, nextStatus, adminPin) {
  requireAdmin_(adminPin);
  const allowed = ['Queued', 'Print', 'Post-Processing', 'QC Passed', 'Handover ke WarePack'];
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    initializeDatabase_();
    const record = readRecord_('ordersQueue', String(orderId));
    if (!record) throw new Error('Production job tidak ditemukan.');
    const currentIndex = allowed.indexOf(record.Status || 'Queued');
    if (currentIndex < 0 || allowed[currentIndex + 1] !== nextStatus) throw new Error('Status hanya dapat dilanjutkan satu tahap pada satu waktu.');
    if (nextStatus === 'QC Passed' && !['QC_Support_Brim', 'QC_Stringing', 'QC_Sub_Assembly', 'QC_Physical'].every(function (key) { return record[key] === true || String(record[key]).toLowerCase() === 'true'; })) {
      throw new Error('Lengkapi seluruh checklist QC sebelum melanjutkan.');
    }
    const reportFields = ['Print_Weight_G', 'Success_Weight_G', 'Waste_Weight_G'];
    const reportComplete = reportFields.every(function (key) {
      return record[key] !== undefined && record[key] !== null && record[key] !== '' && Number.isFinite(Number(record[key])) && Number(record[key]) >= 0;
    });
    if (nextStatus === 'Handover ke WarePack' && (!reportComplete || !(Number(record.Print_Weight_G) > 0))) {
      throw new Error('Catat berat total cetak, sukses, dan waste sebelum handover.');
    }
    record.Status = nextStatus;
    record.Updated_At = new Date().toISOString();
    if (nextStatus === 'Handover ke WarePack') record.Completed_At = record.Updated_At;
    writeRecord_('ordersQueue', record);
    return { success: true, message: 'Status production job diperbarui.', record: record };
  } finally {
    lock.releaseLock();
  }
}

function exportDatabaseJSON(adminPin) {
  requireAdmin_(adminPin);
  const data = getInitialData();
  return JSON.stringify({ format: 'pabrikin-core-ops', version: 1, exportedAt: data.loadedAt, data: data });
}

function importDatabaseJSON(json, adminPin) {
  requireAdmin_(adminPin);
  let parsed;
  try {
    parsed = typeof json === 'string' ? JSON.parse(json) : json;
  } catch (error) {
    throw new Error('File backup bukan JSON yang valid.');
  }
  const incoming = parsed && parsed.data ? parsed.data : parsed;
  if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) throw new Error('Struktur backup JSON tidak valid.');
  const dataKeys = {
    masterConfig: 'config', bomCatalog: 'boms', ordersQueue: 'orders',
    machineLog: 'machineLogs', inventory: 'inventory', contentPipeline: 'contentPipeline'
  };
  Object.keys(dataKeys).forEach(function (collection) {
    if (!Array.isArray(incoming[dataKeys[collection]])) throw new Error('Backup tidak memiliki koleksi ' + dataKeys[collection] + '.');
    const seenIds = {};
    incoming[dataKeys[collection]].forEach(function (record) {
      validateRecord_(collection, record);
      if (record.ID && seenIds[String(record.ID)]) throw new Error('ID duplikat pada koleksi ' + collection + '.');
      if (record.ID) seenIds[String(record.ID)] = true;
    });
  });
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const props = PropertiesService.getScriptProperties();
    Object.keys(dataKeys).forEach(function (collection) {
      const oldIds = readIds_(collection);
      oldIds.forEach(function (id) { props.deleteProperty(recordPropertyKey_(collection, id)); });
      const ids = [];
      incoming[dataKeys[collection]].forEach(function (input) {
        const record = sanitizeRecord_(collection, input);
        record.ID = String(input.ID || Utilities.getUuid());
        if (ids.indexOf(record.ID) >= 0) throw new Error('ID duplikat pada koleksi ' + collection + '.');
        ids.push(record.ID);
        writeRecord_(collection, record);
      });
      writeIds_(collection, ids);
    });
    props.setProperty(DB_PREFIX + 'INITIALIZED', '1');
    return { success: true, message: 'Database berhasil dipulihkan.' };
  } finally {
    lock.releaseLock();
  }
}

function saveOrder(order, adminPin) {
  return createRecord('ordersQueue', order, adminPin);
}
function saveBOM(bom, adminPin) {
  return createRecord('bomCatalog', bom, adminPin);
}
function logMachineActivity(activity, adminPin) {
  return createRecord('machineLog', activity, adminPin);
}
function updateInventoryStock(item, adminPin) {
  requireAdmin_(adminPin);
  initializeDatabase_();
  const existing = readCollection_('inventory').filter(function (record) {
    return String(record.SKU).trim() === String(item && item.SKU || '').trim();
  })[0];
  if (existing) return updateRecord('inventory', existing.ID, item, adminPin);
  return createRecord('inventory', item, adminPin);
}
function saveContentItem(item, adminPin) {
  return createRecord('contentPipeline', item, adminPin);
}

function initializeDatabase_() {
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty(DB_PREFIX + 'INITIALIZED') === '1') return;
  const seeds = seedData_();
  Object.keys(seeds).forEach(function (collection) {
    if (readIds_(collection).length === 0) {
      const ids = [];
      seeds[collection].forEach(function (input) {
        const record = Object.assign({ ID: Utilities.getUuid() }, input);
        ids.push(record.ID);
        writeRecord_(collection, record);
      });
      writeIds_(collection, ids);
    }
  });
  props.setProperty(DB_PREFIX + 'INITIALIZED', '1');
}

function seedData_() {
  const now = new Date().toISOString();
  const due = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10);
  return {
    masterConfig: [{ Key: 'workspaceName', Value: 'Pabrikin Core Ops' }, { Key: 'timezone', Value: 'Asia/Jakarta' }],
    bomCatalog: [
      { SKU: 'PBR-001', Product: 'Desk Organizer Modular', Material: 'PLA Matte Black', Quantity: 185, Unit: 'g', Unit_Cost: 42000, Notes: 'Batch produksi standar', Updated_At: now },
      { SKU: 'PBR-002', Product: 'Cable Clip Set', Material: 'PETG Natural', Quantity: 32, Unit: 'g', Unit_Cost: 8500, Notes: 'Set isi 6', Updated_At: now }
    ],
    ordersQueue: [
      { Order_No: 'PO-2026-041', Customer: 'Studio Karsa', Product: 'Desk Organizer Modular', Quantity: 12, Due_Date: due, Priority: 'High', Status: 'Handover ke WarePack', Material: 'PLA', Color: 'Matte Black', Machine: 'Printer A', Print_Weight_G: 2220, Success_Weight_G: 2070, Waste_Weight_G: 150, QC_Support_Brim: true, QC_Stringing: true, QC_Sub_Assembly: true, QC_Physical: true, Notes: 'Batch warna sama', Created_At: now, Completed_At: now },
      { Order_No: 'PO-2026-042', Customer: 'Ruang Reka', Product: 'Cable Clip Set', Quantity: 30, Due_Date: new Date(Date.now() + 4 * 86400000).toISOString().slice(0, 10), Priority: 'Normal', Status: 'Print', Material: 'PETG', Color: 'Natural', Machine: 'Printer B', Print_Weight_G: 960, Success_Weight_G: 0, Waste_Weight_G: 0, Notes: '', Created_At: now }
    ],
    machineLog: [
      { Machine: 'Printer A', Activity: 'Production Run', Operator: 'Andi', Duration_Minutes: 420, Running_Hours: 42, Status: 'Completed', Notes: 'Batch organizer selesai', Logged_At: now },
      { Machine: 'Printer B', Activity: 'Preventive Maintenance', Operator: 'Nadia', Duration_Minutes: 35, Running_Hours: 0, Status: 'Completed', Notes: 'Bed leveling, bersihkan PEI, lumasi axis', Logged_At: now }
    ],
    inventory: [
      { SKU: 'MAT-PLA-BLK', Item: 'PLA Matte Black', Category: 'Filament', Unit: 'kg', Stock: 8.5, Min_Stock: 3, Location: 'Rak A-01', Updated_At: now },
      { SKU: 'MAT-PETG-NAT', Item: 'PETG Natural', Category: 'Filament', Unit: 'kg', Stock: 2, Min_Stock: 2.5, Location: 'Rak A-02', Updated_At: now }
    ],
    contentPipeline: [
      { Title: 'Desk Organizer Product Shoot', Channel: 'Instagram', Content_Type: 'Product Photo', Owner: 'Maya', Shoot_Date: due, Status: 'Planned', NDA_Status: 'Signed', Notes: 'Monochrome background', Created_At: now }
    ]
  };
}

function validateCollection_(collection) {
  if (!DB_SCHEMAS[collection]) throw new Error('Koleksi database tidak dikenal.');
}
function validateRecord_(collection, record) {
  validateCollection_(collection);
  if (!record || typeof record !== 'object' || Array.isArray(record)) throw new Error('Data ' + collection + ' tidak valid.');
  const requiredByCollection = {
    masterConfig: ['Key'], bomCatalog: ['SKU', 'Product', 'Material', 'Quantity', 'Unit'],
    ordersQueue: ['Order_No', 'Customer', 'Product', 'Quantity', 'Due_Date'],
    machineLog: ['Machine', 'Activity', 'Operator'], inventory: ['SKU', 'Item', 'Stock'],
    contentPipeline: ['Title', 'Channel', 'Content_Type', 'Owner']
  };
  requiredByCollection[collection].forEach(function (field) {
    if (record[field] === undefined || record[field] === null || String(record[field]).trim() === '') {
      throw new Error('Kolom ' + field.replace(/_/g, ' ') + ' wajib diisi.');
    }
  });
  const numericFields = ['Quantity', 'Unit_Cost', 'Stock', 'Min_Stock', 'Duration_Minutes', 'Running_Hours', 'Print_Weight_G', 'Success_Weight_G', 'Waste_Weight_G'];
  numericFields.forEach(function (field) {
    if (record[field] === undefined || record[field] === null || record[field] === '') return;
    if (!Number.isFinite(Number(record[field])) || Number(record[field]) < 0) {
      throw new Error('Kolom ' + field.replace(/_/g, ' ') + ' harus berupa angka nol atau lebih.');
    }
  });
}
function sanitizeRecord_(collection, input) {
  const allowed = DB_SCHEMAS[collection];
  const record = {};
  Object.keys(input).forEach(function (key) {
    if (allowed.indexOf(key) < 0) throw new Error('Kolom ' + key + ' tidak dikenal pada koleksi ' + collection + '.');
    if (key !== 'ID') record[key] = input[key] === null ? '' : input[key];
  });
  return record;
}
function readCollection_(collection) {
  return readIds_(collection).map(function (id) { return readRecord_(collection, id); }).filter(function (record) { return record !== null; });
}
function readIds_(collection) {
  const props = PropertiesService.getScriptProperties();
  const chunks = Number(props.getProperty(indexChunkCountKey_(collection)) || 0);
  if (!chunks) return [];
  const ids = [];
  for (let index = 0; index < chunks; index += 1) {
    let page;
    try { page = JSON.parse(props.getProperty(indexChunkKey_(collection, index)) || '[]'); } catch (error) { throw new Error('Indeks database rusak untuk ' + collection + '.'); }
    if (!Array.isArray(page)) throw new Error('Indeks database tidak valid untuk ' + collection + '.');
    Array.prototype.push.apply(ids, page);
  }
  return ids;
}
function readRecord_(collection, id) {
  const value = PropertiesService.getScriptProperties().getProperty(recordPropertyKey_(collection, id));
  return value ? JSON.parse(value) : null;
}
function writeRecord_(collection, record) {
  const json = JSON.stringify(record);
  if (Utilities.newBlob(json).getBytes().length > 8500) throw new Error('Satu record terlalu besar untuk disimpan.');
  PropertiesService.getScriptProperties().setProperty(recordPropertyKey_(collection, record.ID), json);
  const ids = readIds_(collection);
  if (ids.indexOf(record.ID) < 0) {
    ids.push(record.ID);
    writeIds_(collection, ids);
  }
}
function writeIds_(collection, ids) {
  const props = PropertiesService.getScriptProperties();
  const previous = Number(props.getProperty(indexChunkCountKey_(collection)) || 0);
  const chunks = [];
  for (let index = 0; index < ids.length; index += 180) chunks.push(ids.slice(index, index + 180));
  chunks.forEach(function (chunk, index) { props.setProperty(indexChunkKey_(collection, index), JSON.stringify(chunk)); });
  for (let index = chunks.length; index < previous; index += 1) props.deleteProperty(indexChunkKey_(collection, index));
  props.setProperty(indexChunkCountKey_(collection), String(chunks.length));
}
function indexChunkKey_(collection, index) { return DB_PREFIX + collection + '_INDEX_' + index; }
function indexChunkCountKey_(collection) { return DB_PREFIX + collection + '_INDEX_COUNT'; }
function recordPropertyKey_(collection, id) { return DB_PREFIX + collection + '_RECORD_' + encodeURIComponent(id); }
