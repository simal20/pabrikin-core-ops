const SPREADSHEET_ID = '1E-ZAwlOBgbedVmLFOiUI3Xg-BGxsmxFmbPVhwvXgmmw';
const ADMIN_PIN = '2026';

const SHEET_SCHEMAS = {
  Master_Config: ['Key', 'Value'],
  BOM_Catalog: ['ID', 'SKU', 'Product', 'Material', 'Quantity', 'Unit', 'Unit_Cost', 'Notes', 'Updated_At'],
  Orders_Queue: ['ID', 'Order_No', 'Customer', 'Product', 'Quantity', 'Due_Date', 'Priority', 'Status', 'Notes', 'Created_At'],
  Machine_Log: ['ID', 'Machine', 'Activity', 'Operator', 'Duration_Minutes', 'Status', 'Notes', 'Logged_At'],
  Inventory: ['ID', 'SKU', 'Item', 'Category', 'Unit', 'Stock', 'Min_Stock', 'Location', 'Updated_At'],
  Content_Pipeline: ['ID', 'Title', 'Channel', 'Content_Type', 'Owner', 'Shoot_Date', 'Status', 'NDA_Status', 'Notes', 'Created_At']
};

function getInitialData() {
  const spreadsheet = SpreadsheetApp.openById(SPREADSHEET_ID);
  const data = {};
  Object.keys(SHEET_SCHEMAS).forEach(function (name) {
    data[name] = readSheetRecords_(name, spreadsheet);
  });
  return {
    config: data.Master_Config,
    boms: data.BOM_Catalog,
    orders: data.Orders_Queue,
    machineLogs: data.Machine_Log,
    inventory: data.Inventory,
    contentPipeline: data.Content_Pipeline,
    loadedAt: new Date().toISOString()
  };
}

function verifyAdminPin(adminPin) {
  return String(adminPin || '') === ADMIN_PIN;
}

function requireAdmin_(adminPin) {
  if (!verifyAdminPin(adminPin)) {
    throw new Error('Akses ditolak. Masukkan PIN admin yang valid.');
  }
}

function saveOrder(order, adminPin) {
  requireAdmin_(adminPin);
  return appendRecord_('Orders_Queue', order, {
    Order_No: 'Order_No',
    Customer: 'Customer',
    Product: 'Product',
    Quantity: 'Quantity',
    Due_Date: 'Due_Date',
    Priority: 'Priority',
    Status: 'Status',
    Notes: 'Notes'
  }, ['Order_No', 'Customer', 'Product', 'Quantity', 'Due_Date']);
}

function saveBOM(bom, adminPin) {
  requireAdmin_(adminPin);
  return appendRecord_('BOM_Catalog', bom, {
    SKU: 'SKU',
    Product: 'Product',
    Material: 'Material',
    Quantity: 'Quantity',
    Unit: 'Unit',
    Unit_Cost: 'Unit_Cost',
    Notes: 'Notes'
  }, ['SKU', 'Product', 'Material', 'Quantity', 'Unit', 'Unit_Cost']);
}

function logMachineActivity(activity, adminPin) {
  requireAdmin_(adminPin);
  return appendRecord_('Machine_Log', activity, {
    Machine: 'Machine',
    Activity: 'Activity',
    Operator: 'Operator',
    Duration_Minutes: 'Duration_Minutes',
    Status: 'Status',
    Notes: 'Notes'
  }, ['Machine', 'Activity', 'Operator', 'Duration_Minutes', 'Status']);
}

function updateInventoryStock(item, adminPin) {
  requireAdmin_(adminPin);
  const required = ['SKU', 'Item', 'Stock'];
  validatePayload_(item, required, 'Inventory');
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const sheet = getSheet_('Inventory');
    const values = sheet.getDataRange().getValues();
    const headers = values[0];
    const skuColumn = headers.indexOf('SKU');
    const rowIndex = values.findIndex(function (row, index) {
      return index > 0 && String(row[skuColumn]).trim() === String(item.SKU).trim();
    });
    const now = new Date();
    if (rowIndex > 0) {
      const current = values[rowIndex];
      const record = recordFromRow_(headers, current);
      Object.keys(item).forEach(function (key) {
        const isOptional = ['Category', 'Min_Stock', 'Location'].indexOf(key) >= 0;
        if (!isOptional || (item[key] !== '' && item[key] !== null && item[key] !== undefined)) {
          record[key] = item[key];
        }
      });
      record.Updated_At = now;
      sheet.getRange(rowIndex + 1, 1, 1, headers.length).setValues([headers.map(function (header) {
        return record[header] === undefined ? '' : record[header];
      })]);
      return { success: true, message: 'Stok berhasil diperbarui.', record: serializeRecord_(record) };
    }

    const record = {
      ID: Utilities.getUuid(),
      SKU: item.SKU,
      Item: item.Item,
      Category: item.Category || '',
      Unit: item.Unit || 'pcs',
      Stock: item.Stock,
      Min_Stock: item.Min_Stock || 0,
      Location: item.Location || '',
      Updated_At: now
    };
    sheet.getRange(sheet.getLastRow() + 1, 1, 1, headers.length).setValues([headers.map(function (header) {
      return record[header] === undefined ? '' : record[header];
    })]);
    return { success: true, message: 'Item inventaris berhasil ditambahkan.', record: serializeRecord_(record) };
  } finally {
    lock.releaseLock();
  }
}

function saveContentItem(item, adminPin) {
  requireAdmin_(adminPin);
  return appendRecord_('Content_Pipeline', item, {
    Title: 'Title',
    Channel: 'Channel',
    Content_Type: 'Content_Type',
    Owner: 'Owner',
    Shoot_Date: 'Shoot_Date',
    Status: 'Status',
    NDA_Status: 'NDA_Status',
    Notes: 'Notes'
  }, ['Title', 'Channel', 'Content_Type', 'Owner', 'Shoot_Date']);
}

function appendRecord_(sheetName, input, fields, requiredFields) {
  if (!input || typeof input !== 'object') {
    throw new Error('Data yang dikirim tidak valid.');
  }
  validatePayload_(input, requiredFields, sheetName);
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const sheet = getSheet_(sheetName);
    const headers = SHEET_SCHEMAS[sheetName];
    const record = { ID: Utilities.getUuid() };
    Object.keys(fields).forEach(function (key) {
      record[fields[key]] = input[key] === undefined || input[key] === null ? '' : input[key];
    });
    const timestampColumn = headers.indexOf('Created_At') >= 0 ? 'Created_At' :
      (headers.indexOf('Updated_At') >= 0 ? 'Updated_At' :
        (headers.indexOf('Logged_At') >= 0 ? 'Logged_At' : ''));
    if (timestampColumn) record[timestampColumn] = new Date();
    sheet.getRange(sheet.getLastRow() + 1, 1, 1, headers.length).setValues([headers.map(function (header) {
      return record[header] === undefined ? '' : record[header];
    })]);
    return { success: true, message: 'Data berhasil disimpan.', record: serializeRecord_(record) };
  } finally {
    lock.releaseLock();
  }
}

function validatePayload_(payload, required, label) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new Error('Data ' + label + ' tidak valid.');
  }
  required.forEach(function (field) {
    if (payload[field] === undefined || payload[field] === null || String(payload[field]).trim() === '') {
      throw new Error('Kolom ' + field.replace(/_/g, ' ') + ' wajib diisi.');
    }
  });
}

function readSheetRecords_(sheetName, spreadsheet) {
  const sheet = getSheet_(sheetName, spreadsheet);
  const values = sheet.getDataRange().getValues();
  if (values.length < 2) return [];
  const headers = values[0].map(String);
  return values.slice(1).filter(function (row) {
    return row.some(function (value) { return value !== '' && value !== null; });
  }).map(function (row) {
    return serializeRecord_(recordFromRow_(headers, row));
  });
}

function recordFromRow_(headers, row) {
  const record = {};
  headers.forEach(function (header, index) {
    record[header] = row[index];
  });
  return record;
}

function serializeRecord_(record) {
  const serialized = {};
  Object.keys(record).forEach(function (key) {
    const value = record[key];
    serialized[key] = value instanceof Date ? value.toISOString() : value;
  });
  return serialized;
}

function getSheet_(sheetName, spreadsheet) {
  const schema = SHEET_SCHEMAS[sheetName];
  if (!schema) throw new Error('Tab spreadsheet tidak dikenal: ' + sheetName);
  spreadsheet = spreadsheet || SpreadsheetApp.openById(SPREADSHEET_ID);
  let sheet = spreadsheet.getSheetByName(sheetName);
  if (!sheet) {
    sheet = spreadsheet.insertSheet(sheetName);
    sheet.getRange(1, 1, 1, schema.length).setValues([schema]);
    sheet.setFrozenRows(1);
    return sheet;
  }
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, schema.length).setValues([schema]);
    sheet.setFrozenRows(1);
  }
  return sheet;
}
