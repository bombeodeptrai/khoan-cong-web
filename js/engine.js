(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('xlsx'), require('exceljs'));
  } else {
    root.KhoanCongEngine = factory(root.XLSX, root.ExcelJS);
  }
})(typeof self !== 'undefined' ? self : this, function (XLSX, ExcelJS) {
  'use strict';

  const DEFAULT_WORKERS = [
    { id: 'w1', name: 'Nguyễn Văn Lực', active: true },
    { id: 'w2', name: 'Lê Văn Lộc', active: true },
    { id: 'w3', name: 'Nguyễn Minh Trung', active: true },
    { id: 'w4', name: 'Nguyễn Đình Lâm', active: true },
    { id: 'w5', name: 'Tô Tử Nhơn', active: true },
    { id: 'w6', name: 'Huỳnh Văn Nghĩa', active: true },
  ];

  const DEFAULT_SETTINGS = {
    unitPrices: {
      g400_600: 45000,
      g800: 49500,
      g1000: 54000,
      g1200_1500: 67500,
    },
    quotaMeters: 1560,
    bonusPerMeter: 4500,
    minMonthlyWage: 3000000,
    reminderDays: [26, 27],
    accountantEmail: '',
    ccEmails: '',
    reminderEnabled: true,
    roleAccounts: {
      foreman: { username: 'kieuvietqd', password: 'kieuviet123' },
      qc: { username: 'kieuvietqc', password: 'kieuviet123' },
      accountant: { username: 'kieuvietkt', password: 'kieuviet123' },
    },
  };

  const ROLE_META = {
    foreman: { id: 'foreman', label: 'Quản đốc · Nhà máy VLXD', short: 'Quản đốc', username: 'kieuvietqd' },
    qc: { id: 'qc', label: 'QC / Giám đốc nhà máy', short: 'QC / GĐNM', username: 'kieuvietqc' },
    accountant: { id: 'accountant', label: 'Kế toán', short: 'Kế toán', username: 'kieuvietkt' },
  };

  const ROLE_OPERATORS = [
    { value: 'Quản đốc - Anh Tùng', label: 'Quản đốc · Anh Tùng', role: 'foreman', username: 'kieuvietqd' },
    { value: 'QC - Anh Quý', label: 'QC · Anh Quý', role: 'qc', username: 'kieuvietqc' },
    { value: 'GĐ Nhà máy - Anh Lai', label: 'GĐ Nhà máy · Anh Lai', role: 'qc', username: 'kieuvietqc' },
    { value: 'Kế toán - Chị Liên', label: 'Kế toán · Chị Liên', role: 'accountant', username: 'kieuvietkt' },
  ];

  function authenticateUser(username, password, roleAccounts) {
    const u = String(username || '').trim().toLowerCase();
    const p = String(password || '').trim();
    if (!u || !p) return null;
    const base = DEFAULT_SETTINGS.roleAccounts;
    const custom = roleAccounts || {};
    for (const role of Object.keys(base)) {
      const merged = { ...base[role], ...(custom[role] || {}) };
      if (String(merged.username || '').trim().toLowerCase() === u && String(merged.password || '') === p) {
        return { role, username: merged.username };
      }
    }
    return null;
  }

  const KNOWN_PIPE_CODES = [
    { code: "D400-H10-4M", name: "Cống D400-H10-4M", diam: 400, length: 4 },
    { code: "D400-H30-3M", name: "Cống D400-H30-3M", diam: 400, length: 3 },
    { code: "D400-H30-4M", name: "Cống D400-H30-4M", diam: 400, length: 4 },
    { code: "D600-C-4M", name: "Cống D600-C-4M", diam: 600, length: 4 },
    { code: "D600-H10-1M", name: "Cống D600-H10-1M", diam: 600, length: 1 },
    { code: "D600-H10-2M", name: "Cống D600-H10-2M", diam: 600, length: 2 },
    { code: "D600-H10-2MKDA", name: "Cống D600-H10-2M không đầu âm", diam: 600, length: 2 },
    { code: "D600-H10-3M-KA", name: "Cống D600-H10-3m không đầu âm", diam: 600, length: 3 },
    { code: "D600-H10-4M", name: "Cống D600-H10-4M", diam: 600, length: 4 },
    { code: "D600-H30-2.6MKDA", name: "Cống D600-H30-2.6M không đầu âm", diam: 600, length: 2.6 },
    { code: "D600-H30-2.7MKDA", name: "Cống D600-H30-2.7M Không đầu âm", diam: 600, length: 2.7 },
    { code: "D600-H30-2M", name: "Cống D600-H30-2M", diam: 600, length: 2 },
    { code: "D600-H30-2M-KA", name: "Cống D600-H30-2m không đầu âm", diam: 600, length: 2 },
    { code: "D600-H30-3.75MKDA", name: "Cống D600-H30-3.75M Không đầu âm", diam: 600, length: 3.75 },
    { code: "D600-H30-3M", name: "Cống D600-H30-3M", diam: 600, length: 3 },
    { code: "D600-H30-4M", name: "Cống D600-H30-4M", diam: 600, length: 4 },
    { code: "D600-H5-2M-KA", name: "Cống D600-H5-2m không đầu âm", diam: 600, length: 2 },
    { code: "D600-H5-3.75MKDA", name: "Cống D600-H5-3.75M Không đầu âm", diam: 600, length: 3.75 },
    { code: "D600-H5-3M-KA", name: "Cống D600-H5-3m không đầu âm", diam: 600, length: 3 },
    { code: "D600-H5-4M", name: "Cống D600-H5-4M", diam: 600, length: 4 },
    { code: "D800-C-4M", name: "Cống D800-C-4M", diam: 800, length: 4 },
    { code: "D800-H10-2M", name: "Cống D800-H10-2m", diam: 800, length: 2 },
    { code: "D800-H10-3M", name: "Cống D800-H10-3M", diam: 800, length: 3 },
    { code: "D800-H10-4M", name: "Cống D800-H10-4M", diam: 800, length: 4 },
    { code: "D800-H30-1M", name: "Cống D800-H30-1m", diam: 800, length: 1 },
    { code: "D800-H30-2M", name: "Cống D800-H30-2m", diam: 800, length: 2 },
    { code: "D800-H30-4M", name: "Cống D800-H30-4M", diam: 800, length: 4 },
    { code: "D800-H5-4M", name: "Cống D800-H5-4M", diam: 800, length: 4 },
    { code: "D800-MAU-4M", name: "Cống D800-MAU-4M", diam: 800, length: 4 },
    { code: "D1000-C-1.2M", name: "Cống D1000-C-1.2M", diam: 1000, length: 1.2 },
    { code: "D1000-C-4M", name: "Cống D1000-C-4M", diam: 1000, length: 4 },
    { code: "D1000-H10-1.5M", name: "Cống D1000-H10-1.5M", diam: 1000, length: 1.5 },
    { code: "D1000-H10-1M", name: "Cống D1000-H10-1M", diam: 1000, length: 1 },
    { code: "D1000-H10-2.5M", name: "Cống D1000-H10-2.5M", diam: 1000, length: 2.5 },
    { code: "D1000-H10-2.5MKDA", name: "Cống D1000-H10-2.5m KHÔNG ĐẦU ÂM", diam: 1000, length: 2.5 },
    { code: "D1000-H10-2M", name: "Cống D1000-H10-2M", diam: 1000, length: 2 },
    { code: "D1000-H10-3.5M", name: "Cống D1000-H10-3.5M", diam: 1000, length: 3.5 },
    { code: "D1000-H10-3M", name: "Cống D1000-H10-3M", diam: 1000, length: 3 },
    { code: "D1000-H10-4M", name: "Cống D1000-H10-4M", diam: 1000, length: 4 },
    { code: "D1000-H30-0.44M", name: "Cống D1000-H30-0.44M", diam: 1000, length: 0.44 },
    { code: "D1000-H30-0.97MKDA", name: "Cống D1000-H30-0.97M không đầu âm", diam: 1000, length: 0.97 },
    { code: "D1000-H30-1.2M", name: "Cống D1000-H30-1.2M", diam: 1000, length: 1.2 },
    { code: "D1000-H30-1.55KDA", name: "Cống D1000-H30-1.55M Không đầu âm", diam: 1000, length: 1.55 },
    { code: "D1000-H30-1.5M", name: "Cống D1000-H30-1.5M", diam: 1000, length: 1.5 },
    { code: "D1000-H30-1.91M", name: "Cống D1000-H30-1.91M", diam: 1000, length: 1.91 },
    { code: "D1000-H30-1.94M", name: "Cống D1000-H30-1.94M", diam: 1000, length: 1.94 },
    { code: "D1000-H30-1M", name: "Cống D1000-H30-1M", diam: 1000, length: 1 },
    { code: "D1000-H30-2.5M", name: "Cống D1000-H30-2.5M", diam: 1000, length: 2.5 },
    { code: "D1000-H30-2.69M", name: "Cống D1000-H30-2.69M", diam: 1000, length: 2.69 },
    { code: "D1000-H30-2.6M", name: "Cống D1000-H30-2.6M", diam: 1000, length: 2.6 },
    { code: "D1000-H30-2.6M-K", name: "Cống D1000-H30-2.6M không đầu âm", diam: 1000, length: 2.6 },
    { code: "D1000-H30-2M", name: "Cống D1000-H30-2M", diam: 1000, length: 2 },
    { code: "D1000-H30-3.2M", name: "Cống D1000-H30-3.2M", diam: 1000, length: 3.2 },
    { code: "D1000-H30-3.5M", name: "Cống D1000-H30-3.5M", diam: 1000, length: 3.5 },
    { code: "D1000-H30-3M", name: "Cống D1000-H30-3M", diam: 1000, length: 3 },
    { code: "D1000-H30-4M", name: "Cống D1000-H30-4M", diam: 1000, length: 4 },
    { code: "D1000-H5-0.56M", name: "Cống D1000-H5-0.56M", diam: 1000, length: 0.56 },
    { code: "D1000-H5-0.63M", name: "Cống D1000-H5-0.63M", diam: 1000, length: 0.63 },
    { code: "D1000-H5-0.65M", name: "Cống D1000-H5-0.65M", diam: 1000, length: 0.65 },
    { code: "D1000-H5-0.6KDA", name: "Cống D1000-H5-0.6M không đầu âm", diam: 1000, length: 0.6 },
    { code: "D1000-H5-0.7M", name: "Cống D1000-H5-0.7M", diam: 1000, length: 0.7 },
    { code: "D1000-H5-0.8M-KA", name: "Cống D1000-H5-0.8m không đầu âm", diam: 1000, length: 0.8 },
    { code: "D1000-H5-0.98M", name: "Cống D1000-H5-0.98M", diam: 1000, length: 0.98 },
    { code: "D1000-H5-0.9MKDA", name: "Cống D1000-H5-0.9M Không đầu âm", diam: 1000, length: 0.9 },
    { code: "D1000-H5-1.46M", name: "Cống D1000-H5-1.46M", diam: 1000, length: 1.46 },
    { code: "D1000-H5-1.55KDA", name: "Cống D1000-H5-1.55 KHÔNG ĐẦU ÂM", diam: 1000, length: 1.55 },
    { code: "D1000-H5-1.5M", name: "Cống D1000-H5-1.5M", diam: 1000, length: 1.5 },
    { code: "D1000-H5-1.5M-KA", name: "Cống D1000-H5-1.5m không đầu âm", diam: 1000, length: 1.5 },
    { code: "D1000-H5-1.65M", name: "Cống D1000-H5-1.65M không đầu âm", diam: 1000, length: 1.65 },
    { code: "D1000-H5-1.6M-KA", name: "Cống D1000-H5-1.6m không đầu âm", diam: 1000, length: 1.6 },
    { code: "D1000-H5-1.70M", name: "Cống D1000-H5-1.70M", diam: 1000, length: 1.7 },
    { code: "D1000-H5-1.73M", name: "Cống D1000-H5-1.73M", diam: 1000, length: 1.73 },
    { code: "D1000-H5-1.75M", name: "Cống D1000-H5-1.75M", diam: 1000, length: 1.75 },
    { code: "D1000-H5-1.75MKDA", name: "Cống D1000-H5-1.75M không đầu âm", diam: 1000, length: 1.75 },
    { code: "D1000-H5-1.8M", name: "Cống D1000-H5-1.8M", diam: 1000, length: 1.8 },
    { code: "D1000-H5-1.93M", name: "Cống D1000-H5-1.93M", diam: 1000, length: 1.93 },
    { code: "D1000-H5-1M", name: "Cống D1000-H5-1M", diam: 1000, length: 1 },
    { code: "D1000-H5-1MKDA", name: "Cống D1000-H5-1M không đầu âm", diam: 1000, length: 1 },
    { code: "D1000-H5-2.19M", name: "Cống D1000-H5-2.19M", diam: 1000, length: 2.19 },
    { code: "D1000-H5-2.2M", name: "Cống D1000-H5-2.2M", diam: 1000, length: 2.2 },
    { code: "D1000-H5-2.2MKDA", name: "Cống D1000-H5-2.2M Không đầu âm", diam: 1000, length: 2.2 },
    { code: "D1000-H5-2.34KDA", name: "Cống D1000-H5-2.34 KHÔNG ĐẦU ÂM", diam: 1000, length: 2.34 },
    { code: "D1000-H5-2.48M", name: "Cống D1000-H5-2.48M", diam: 1000, length: 2.48 },
    { code: "D1000-H5-2.4M", name: "Cống D1000-H5-2.4M", diam: 1000, length: 2.4 },
    { code: "D1000-H5-2.53MKDA", name: "Cống D1000-H5-2.53M không đầu âm", diam: 1000, length: 2.53 },
    { code: "D1000-H5-2.5M", name: "Cống D1000-H5-2.5M", diam: 1000, length: 2.5 },
    { code: "D1000-H5-2.63M", name: "Cống D1000-H5-2.63m", diam: 1000, length: 2.63 },
    { code: "D1000-H5-2.63MKDA", name: "Cống D1000-H5-2.63M không đầu âm", diam: 1000, length: 2.63 },
    { code: "D1000-H5-2.6MKDA", name: "Cống D1000-H5-2.6M không đầu âm", diam: 1000, length: 2.6 },
    { code: "D1000-H5-2.72KDA", name: "Cống D1000-H5-2.72 KHÔNG ĐẦU ÂM", diam: 1000, length: 2.72 },
    { code: "D1000-H5-2.7MKDA", name: "Cống D1000-H5-2.7M không đầu âm", diam: 1000, length: 2.7 },
    { code: "D1000-H5-2.85M", name: "Cống D1000-H5-2.85M", diam: 1000, length: 2.85 },
    { code: "D1000-H5-2.99KDA", name: "Cống D1000-H5-2.99 KHÔNG ĐẦU ÂM", diam: 1000, length: 2.99 },
    { code: "D1000-H5-2M", name: "Cống D1000-H5-2M", diam: 1000, length: 2 },
    { code: "D1000-H5-2MKDA", name: "Cống D1000-H5-2M Không đầu âm", diam: 1000, length: 2 },
    { code: "D1000-H5-3.16M-KA", name: "Cống D1000-H5-3.16M không đầu âm", diam: 1000, length: 3.16 },
    { code: "D1000-H5-3.21M", name: "Cống D1000-H5-3.21M", diam: 1000, length: 3.21 },
    { code: "D1000-H5-3.45MKDA", name: "Cống D1000-H5-3.45M không đầu âm", diam: 1000, length: 3.45 },
    { code: "D1000-H5-3.5M", name: "Cống D1000-H5-3.5M", diam: 1000, length: 3.5 },
    { code: "D1000-H5-3.6M", name: "Cống D1000-H5-3.6M", diam: 1000, length: 3.6 },
    { code: "D1000-H5-3M", name: "Cống D1000-H5-3M", diam: 1000, length: 3 },
    { code: "D1000-H5-4M", name: "Cống D1000-H5-4M", diam: 1000, length: 4 },
    { code: "D1000-KC25-1.6MKDA", name: "Cống D1000-KC25-1.6M Không đầu âm", diam: 1000, length: 1.6 },
    { code: "D1000-KC25-1.7MKDA", name: "Cống D1000-KC25-1.7MKDA", diam: 1000, length: 1.7 },
    { code: "D1000-MAU-4M", name: "Cống D1000-MAU-4M", diam: 1000, length: 4 },
    { code: "D1200-C-1.2M", name: "Cống D1200-C-1.2M", diam: 1200, length: 1.2 },
    { code: "D1200-C-1.88MKDA", name: "Cống D1200-C-1.88M không đầu âm", diam: 1200, length: 1.88 },
    { code: "D1200-C-3.57MKDA", name: "Cống D1200-C-3.57M không đầu âm", diam: 1200, length: 3.57 },
    { code: "D1200-C-3.6MKDA", name: "Cống D1200-C-3.6M Không đầu âm", diam: 1200, length: 3.6 },
    { code: "D1200-C-3.76MKDA", name: "Cống D1200-C-3.76M Không đầu âm", diam: 1200, length: 3.76 },
    { code: "D1200-C-4M", name: "Cống D1200-C-4M", diam: 1200, length: 4 },
    { code: "D1200-H10-1M", name: "Cống D1200-H10-1M", diam: 1200, length: 1 },
    { code: "D1200-H10-2.2M", name: "Cống D1200-H10-2.2M", diam: 1200, length: 2.2 },
    { code: "D1200-H10-2.5M", name: "Cống D1200-H10-2.5M", diam: 1200, length: 2.5 },
    { code: "D1200-H10-2M", name: "Cống D1200-H10-2M", diam: 1200, length: 2 },
    { code: "D1200-H10-3M", name: "Cống D1200-H10-3M", diam: 1200, length: 3 },
    { code: "D1200-H10-4M", name: "Cống D1200-H10-4M", diam: 1200, length: 4 },
    { code: "D1200-H30-1.42M-KA", name: "Cống D1200-H30-1.42M không đầu âm", diam: 1200, length: 1.42 },
    { code: "D1200-H30-1.52KDA", name: "Cống D1200-H30-1.52 KHÔNG ĐẦU ÂM", diam: 1200, length: 1.52 },
    { code: "D1200-H30-1.5M", name: "Cống D1200-H30-1.5M", diam: 1200, length: 1.5 },
    { code: "D1200-H30-1.69M", name: "Cống D1200-H30-1.69M", diam: 1200, length: 1.69 },
    { code: "D1200-H30-1M", name: "Cống D1200-H30-1M", diam: 1200, length: 1 },
    { code: "D1200-H30-2.4M", name: "Cống D1200-H30-2.4M", diam: 1200, length: 2.4 },
    { code: "D1200-H30-2M", name: "Cống D1200-H30-2M", diam: 1200, length: 2 },
    { code: "D1200-H30-3M", name: "Cống D1200-H30-3M", diam: 1200, length: 3 },
    { code: "D1200-H30-4M", name: "Cống D1200-H30-4M", diam: 1200, length: 4 },
    { code: "D1200-H5-0.83M-KA", name: "Cống D1200-H5-0.83m không đầu âm", diam: 1200, length: 0.83 },
    { code: "D1200-H5-0.8MKDA", name: "Cống D1200-H5-0.8M Không đầu âm", diam: 1200, length: 0.8 },
    { code: "D1200-H5-1.07MKDA", name: "Cống D1200-H5-1.07M không đầu âm", diam: 1200, length: 1.07 },
    { code: "D1500-H30-3M", name: "Cống D1500-H30-3M", diam: 1500, length: 3 },
    { code: "D1500-H30-4M", name: "Cống D1500-H30-4M", diam: 1500, length: 4 },
  ];

  const KNOWN_DIAMS = new Set([400, 600, 800, 1000, 1200, 1500]);

  function getGroupIndex(diam) {
    if (diam <= 600) return 0;
    if (diam === 800) return 1;
    if (diam === 1000) return 2;
    return 3;
  }

  function getGroupLabel(groupIdx) {
    return ['400-600', '800', '1000', '1200-1500'][groupIdx] || '1200-1500';
  }

  function getUnitPrice(groupIdx, unitPrices) {
    const p = unitPrices || DEFAULT_SETTINGS.unitPrices;
    const keys = ['g400_600', 'g800', 'g1000', 'g1200_1500'];
    return Number(p[keys[groupIdx]] || 0);
  }

  function buildCustomPipe({ diam, spec = 'H30', length, suffix = '' }) {
    const d = parseInt(diam, 10);
    const len = parseFloat(String(length).replace(',', '.'));
    if (!KNOWN_DIAMS.has(d)) {
      return { ok: false, error: 'Đường kính phải thuộc nhóm 400, 600, 800, 1000, 1200 hoặc 1500.' };
    }
    if (!Number.isFinite(len) || len <= 0 || len > 10) {
      return { ok: false, error: 'Chiều dài cống phải lớn hơn 0 và nhỏ hơn hoặc bằng 10m.' };
    }
    const cleanSpec = String(spec || 'H30').trim().toUpperCase().replace(/[^A-Z0-9]/g, '') || 'H30';
    const cleanSuffix = String(suffix || '').trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
    const lenStr = Number(len.toFixed(2)).toString();
    const sufPart = cleanSuffix ? (cleanSuffix.startsWith('-') ? cleanSuffix : `-${cleanSuffix}`) : '';
    const code = `D${d}-${cleanSpec}-${lenStr}M${sufPart}`;
    const name = `Cống ${code}${cleanSuffix.includes('KA') || cleanSuffix.includes('KDA') ? ' (theo công trình)' : ''}`;
    return {
      ok: true,
      code,
      name,
      diam: d,
      length: Number(lenStr),
      groupIdx: getGroupIndex(d),
    };
  }

  function parsePipeCode(code, name) {
    const c = String(code || '').trim();
    const n = String(name || '').trim();
    const cm = c.match(/^D(\d+)-.*?(\d+(?:[.,]\d+)?)(?:M|KDA|KA)/i);
    const nm = n.match(/D(\d+).*?(\d+(?:[.,]\d+)?)\s*(?:m\b|m(?=\s|$|-)|không đầu âm|kda)/i);

    const fromCode = cm ? { diam: parseInt(cm[1], 10), length: parseFloat(cm[2].replace(',', '.')) } : null;
    const fromName = nm ? { diam: parseInt(nm[1], 10), length: parseFloat(nm[2].replace(',', '.')) } : null;

    if (!fromCode && !fromName) return { ok: false, error: 'Không tách được đường kính/chiều dài' };
    if (fromCode && fromName) {
      if (fromCode.diam !== fromName.diam || Math.abs(fromCode.length - fromName.length) > 0.0001) {
        return {
          ok: false,
          error: `Lệch mã (${c}: D${fromCode.diam}/${fromCode.length}m) vs tên (${n}: D${fromName.diam}/${fromName.length}m)`,
        };
      }
    }
    const res = fromCode || fromName;
    if (!KNOWN_DIAMS.has(res.diam)) {
      return { ok: false, error: `Đường kính lạ D${res.diam} chưa có trong bảng đơn giá` };
    }
    return {
      ok: true,
      diam: res.diam,
      length: res.length,
      groupIdx: getGroupIndex(res.diam),
    };
  }

  function parseBravoDate(val) {
    if (typeof val === 'number' && val > 20000) {
      const d = XLSX.SSF.parse_date_code(val);
      if (d && d.y && d.m && d.d) return { y: d.y, m: d.m, d: d.d };
    }
    const s = String(val || '').trim();
    const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
    if (m) {
      const day = parseInt(m[1], 10);
      const month = parseInt(m[2], 10);
      let year = parseInt(m[3], 10);
      if (year < 100) year += 2000;
      return { y: year, m: month, d: day };
    }
    const iso = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (iso) {
      return { y: parseInt(iso[1], 10), m: parseInt(iso[2], 10), d: parseInt(iso[3], 10) };
    }
    return null;
  }

  function parseBravoArrayBuffer(arrayBuf, filename) {
    const data = arrayBuf instanceof Uint8Array ? arrayBuf : new Uint8Array(arrayBuf);
    const wb = XLSX.read(data, { type: 'array', cellDates: false });
    const sh = wb.Sheets[wb.SheetNames[0]];
    const rawRows = XLSX.utils.sheet_to_json(sh, { header: 1, raw: true, defval: '' });

    let colMa = 0, colNgay = 1, colSo = 2, colVatTu = 4, colKho = 5, colSoLuong = 6, colTenVT = 11, colDvt = 12, colCongDoan = 13;
    let startDataRow = 7;

    for (let r = 0; r < Math.min(15, rawRows.length); r++) {
      const row = rawRows[r].map((v) => String(v || '').trim());
      if (row.includes('Vật tư') && row.includes('Số lượng')) {
        row.forEach((txt, idx) => {
          if (txt === 'Vật tư') colVatTu = idx;
          else if (txt === 'Số lượng') colSoLuong = idx;
          else if (txt === 'Tên vật tư') colTenVT = idx;
          else if (txt === 'Đvt') colDvt = idx;
          else if (txt === 'Công đoạn') colCongDoan = idx;
          else if (txt === 'Kho') colKho = idx;
        });
        if (r + 1 < rawRows.length) {
          const nextRow = rawRows[r + 1].map((v) => String(v || '').trim());
          nextRow.forEach((txt, idx) => {
            if (txt === 'Mã') colMa = idx;
            else if (txt === 'Ngày') colNgay = idx;
            else if (txt === 'Số') colSo = idx;
          });
        }
        startDataRow = r + 2;
        break;
      }
    }

    const records = [];
    const errors = [];
    const warnings = [];

    for (let r = startDataRow; r < rawRows.length; r++) {
      const row = rawRows[r];
      if (!row || row.length === 0) continue;

      const ma = String(row[colMa] || '').trim();
      const cd = String(row[colCongDoan] || '').trim();
      const code = String(row[colVatTu] || '').trim();
      const name = String(row[colTenVT] || '').trim();
      const so = String(row[colSo] || '').trim();
      const kho = String(row[colKho] || '').trim();
      const dvt = String(row[colDvt] || '').trim() || 'Cái';

      if (ma !== 'TP' || cd !== 'SX001') {
        if ((cd === 'SX001' || /^D\d+/i.test(code) || /^Cống\s/i.test(name)) && (ma !== '' || code !== '')) {
          warnings.push(`Dòng ${r + 1}: Có dấu hiệu Cống nhưng Mã='${ma}', Công đoạn='${cd}', VT='${code}'`);
        }
        continue;
      }

      const dt = parseBravoDate(row[colNgay]);
      if (!dt) {
        errors.push(`Dòng ${r + 1}: Không đọc được ngày '${row[colNgay]}' cho mã '${code}'`);
        continue;
      }

      const qty = Number(row[colSoLuong]);
      if (!Number.isFinite(qty) || qty <= 0) {
        errors.push(`Dòng ${r + 1}: Số lượng bất thường (${row[colSoLuong]}) cho mã '${code}'`);
        continue;
      }

      const parsed = parsePipeCode(code, name);
      if (!parsed.ok) {
        errors.push(`Dòng ${r + 1}: ${parsed.error} (Mã='${code}', Tên='${name}')`);
        continue;
      }

      records.push({
        rowNum: r + 1,
        voucher: so,
        kho,
        year: dt.y,
        month: dt.m,
        day: dt.d,
        code,
        name,
        dvt,
        diam: parsed.diam,
        groupIdx: parsed.groupIdx,
        length: parsed.length,
        qty,
      });
    }

    if (errors.length > 0) return { ok: false, filename, errors, warnings };
    if (records.length === 0) {
      return { ok: false, filename, errors: ['Không tìm thấy dòng thành phẩm cống (TP + SX001) nào trong file Bravo.'], warnings };
    }

    const months = new Set(records.map((x) => `${x.year}-${String(x.month).padStart(2, '0')}`));
    if (months.size > 1) warnings.push(`File chứa dữ liệu nhiều tháng: ${[...months].join(', ')}`);

    const first = records[0];
    const totalQty = records.reduce((s, x) => s + x.qty, 0);
    const totalMeters = records.reduce((s, x) => s + x.qty * x.length, 0);

    return {
      ok: true,
      filename: filename || '',
      monthKey: `${first.year}-${String(first.month).padStart(2, '0')}`,
      year: first.year,
      month: first.month,
      rowCount: records.length,
      totalQty,
      totalMeters: Math.round(totalMeters * 10000) / 10000,
      records,
      warnings,
    };
  }

  function daysInMonth(year, month) {
    return new Date(year, month, 0).getDate();
  }

  function getEffectivePayrollWorkers(workers, entries) {
    const workedIds = new Set();
    for (const e of (entries || [])) {
      if (Number(e.qty) > 0 && Array.isArray(e.workerIds)) {
        e.workerIds.forEach((id) => workedIds.add(id));
      }
    }
    return (workers || []).filter((w) => w.active !== false || workedIds.has(w.id));
  }

  function calculateMonth({
    year,
    month,
    entries = [],
    workers = [],
    settings = DEFAULT_SETTINGS,
    approvals = {},
    includeEmptyDays = true,
    onlyApproved = false,
  }) {
    const numDays = daysInMonth(year, month);
    const defaultActiveWorkers = workers.filter((w) => w.active !== false);
    const activeWorkers = getEffectivePayrollWorkers(workers, entries);
    const activeIds = new Set(activeWorkers.map((w) => w.id));
    const unitPrices = { ...DEFAULT_SETTINGS.unitPrices, ...(settings.unitPrices || {}) };
    const quotaMeters = Number(settings.quotaMeters ?? DEFAULT_SETTINGS.quotaMeters);
    const bonusPerMeter = Number(settings.bonusPerMeter ?? DEFAULT_SETTINGS.bonusPerMeter);
    const minMonthlyWage = Number(settings.minMonthlyWage ?? DEFAULT_SETTINGS.minMonthlyWage);

    const batches = [];
    const workerDayWorked = {};
    activeWorkers.forEach((w) => { workerDayWorked[w.id] = new Set(); });

    const approvalStats = {
      daysWithData: 0,
      approvedDays: 0,
      pendingDays: 0,
      rejectedDays: 0,
      draftDays: 0,
      approvedQty: 0,
      approvedMeters: 0,
      approvedAmount: 0,
    };

    for (let d = 1; d <= numDays; d++) {
      const dayAppr = approvals[String(d)] || { status: 'draft' };
      const rawDayEntries = entries.filter((e) => Number(e.day) === d && Number(e.qty) > 0);

      if (rawDayEntries.length > 0) {
        approvalStats.daysWithData++;
        if (dayAppr.status === 'approved') approvalStats.approvedDays++;
        else if (dayAppr.status === 'pending') approvalStats.pendingDays++;
        else if (dayAppr.status === 'rejected') approvalStats.rejectedDays++;
        else approvalStats.draftDays++;
      }

      const dayEntries = onlyApproved && dayAppr.status !== 'approved' ? [] : rawDayEntries;

      if (dayEntries.length === 0) {
        if (includeEmptyDays) {
          batches.push({
            key: d,
            isMain: true,
            day: d,
            approvalStatus: dayAppr.status || 'draft',
            groups: [null, null, null, null],
            totalQty: 0,
            totalMeters: 0,
            amount: 0,
            attendance: {},
            workerCount: 0,
            perWorkerPay: 0,
          });
        }
        continue;
      }

      const shiftMap = new Map();
      for (const e of dayEntries) {
        const parsed = e.diam && e.length
          ? { ok: true, diam: Number(e.diam), length: Number(e.length), groupIdx: getGroupIndex(Number(e.diam)) }
          : parsePipeCode(e.code, e.name);
        if (!parsed.ok) continue;

        const validCrew = (Array.isArray(e.workerIds) ? e.workerIds : defaultActiveWorkers.map((w) => w.id))
          .filter((id) => activeIds.has(id));
        const uniqueCrew = [...new Set(validCrew)].sort();
        const sig = uniqueCrew.join(',');
        if (!shiftMap.has(sig)) shiftMap.set(sig, { crew: uniqueCrew, items: [] });
        shiftMap.get(sig).items.push({ groupIdx: parsed.groupIdx, length: parsed.length, qty: Number(e.qty) });
      }

      const shifts = [...shiftMap.values()].sort((a, b) => {
        if (b.crew.length !== a.crew.length) return b.crew.length - a.crew.length;
        const qA = a.items.reduce((s, x) => s + x.qty, 0);
        const qB = b.items.reduce((s, x) => s + x.qty, 0);
        return qB - qA;
      });

      let subIdx = 0;
      for (const shift of shifts) {
        const grpLists = [[], [], [], []];
        let maxRows = 1;
        for (let g = 0; g < 4; g++) {
          const byLen = new Map();
          for (const it of shift.items.filter((x) => x.groupIdx === g)) {
            byLen.set(it.length, (byLen.get(it.length) || 0) + it.qty);
          }
          const sorted = [...byLen.entries()].map(([length, qty]) => ({ length, qty })).sort((a, b) => b.length - a.length);
          grpLists[g] = sorted;
          if (sorted.length > maxRows) maxRows = sorted.length;
        }

        const attendance = {};
        activeWorkers.forEach((w) => {
          const present = shift.crew.includes(w.id);
          attendance[w.id] = present ? 1 : 0;
          if (present) workerDayWorked[w.id].add(d);
        });
        const workerCount = shift.crew.length;

        for (let r = 0; r < maxRows; r++) {
          const key = subIdx === 0 ? d : `${d}${String.fromCharCode(96 + subIdx)}`;
          const groups = [0, 1, 2, 3].map((g) => (r < grpLists[g].length ? grpLists[g][r] : null));
          let totalQty = 0, totalMeters = 0, amount = 0;
          groups.forEach((cell, g) => {
            if (cell) {
              const m = cell.qty * cell.length;
              totalQty += cell.qty;
              totalMeters += m;
              amount += m * getUnitPrice(g, unitPrices);
            }
          });
          totalMeters = Math.round(totalMeters * 10000) / 10000;
          amount = Math.round(amount * 100) / 100;
          const perWorkerPay = workerCount > 0 ? amount / workerCount : 0;

          if (dayAppr.status === 'approved') {
            approvalStats.approvedQty += totalQty;
            approvalStats.approvedMeters += totalMeters;
            approvalStats.approvedAmount += amount;
          }

          batches.push({
            key,
            isMain: subIdx === 0,
            day: d,
            approvalStatus: dayAppr.status || 'draft',
            groups,
            totalQty,
            totalMeters,
            amount,
            attendance,
            workerCount,
            perWorkerPay,
          });
          subIdx++;
        }
      }
    }

    approvalStats.approvedMeters = Math.round(approvalStats.approvedMeters * 10000) / 10000;
    approvalStats.approvedAmount = Math.round(approvalStats.approvedAmount * 100) / 100;

    const groupQty = [0, 0, 0, 0];
    const groupMeters = [0, 0, 0, 0];
    let totalQty = 0, totalMeters = 0, totalAmount = 0, totalManBatches = 0;

    for (const b of batches) {
      b.groups.forEach((cell, g) => {
        if (cell) {
          groupQty[g] += cell.qty;
          groupMeters[g] += cell.qty * cell.length;
        }
      });
      totalQty += b.totalQty;
      totalMeters += b.totalMeters;
      totalAmount += b.amount;
      totalManBatches += b.workerCount;
    }

    totalMeters = Math.round(totalMeters * 10000) / 10000;
    totalAmount = Math.round(totalAmount * 100) / 100;
    const overMeters = Math.round((totalMeters - quotaMeters) * 10000) / 10000;
    const totalBonus = overMeters > 0 ? Math.round(overMeters * bonusPerMeter * 100) / 100 : 0;
    const participatingWorkers = activeWorkers.filter((w) => workerDayWorked[w.id].size > 0).length;
    const bonusPerWorker = participatingWorkers > 0 ? totalBonus / participatingWorkers : 0;

    const workerSummary = activeWorkers.map((w) => {
      let pieceWage = 0;
      for (const b of batches) {
        if (b.attendance[w.id] > 0) pieceWage += b.attendance[w.id] * b.perWorkerPay;
      }
      const daysWorked = workerDayWorked[w.id].size;
      const workerBonus = daysWorked > 0 ? bonusPerWorker : 0;
      const rawIncome = pieceWage + workerBonus;
      const minTopUp = (daysWorked > 0 && minMonthlyWage > 0 && rawIncome < minMonthlyWage)
        ? (minMonthlyWage - rawIncome)
        : 0;
      return {
        id: w.id,
        name: w.name,
        daysWorked,
        pieceWage: Math.round(pieceWage * 100) / 100,
        bonusWage: Math.round(workerBonus * 100) / 100,
        minTopUp: Math.round(minTopUp * 100) / 100,
        rawIncome: Math.round(rawIncome * 100) / 100,
        totalIncome: Math.round((rawIncome + minTopUp) * 100) / 100,
      };
    });

    return {
      year,
      month,
      daysInMonth: numDays,
      batches,
      approvalStats,
      allApproved: approvalStats.daysWithData > 0 && approvalStats.approvedDays === approvalStats.daysWithData,
      summary: {
        groupQty,
        groupMeters: groupMeters.map((m) => Math.round(m * 10000) / 10000),
        totalQty,
        totalMeters,
        totalAmount,
        totalManBatches,
        quotaMeters,
        overMeters,
        totalBonus,
        bonusPerWorker,
        participatingWorkers,
        minMonthlyWage,
        totalDaysWorked: workerSummary.reduce((s, w) => s + w.daysWorked, 0),
        totalWorkerPieceWage: Math.round(workerSummary.reduce((s, w) => s + w.pieceWage, 0) * 100) / 100,
        totalMinTopUp: Math.round(workerSummary.reduce((s, w) => s + w.minTopUp, 0) * 100) / 100,
        totalWorkerIncome: Math.round(workerSummary.reduce((s, w) => s + w.totalIncome, 0) * 100) / 100,
      },
      workerSummary,
    };
  }

  function reconcileWithBravo({ year, month, entries = [], bravoParsed, approvals = {} }) {
    const numDays = daysInMonth(year, month);
    const bravoRecords = (bravoParsed && bravoParsed.records) ? bravoParsed.records : [];
    const days = [];
    let matchedDays = 0, diffDays = 0, appTotalQty = 0, appTotalMeters = 0, bravoTotalQty = 0, bravoTotalMeters = 0;

    for (let d = 1; d <= numDays; d++) {
      const appDay = entries.filter((e) => Number(e.day) === d && Number(e.qty) > 0);
      const brDay = bravoRecords.filter((r) => Number(r.day) === d);
      const dayAppr = approvals[String(d)] || { status: 'draft' };

      const appMap = new Map();
      for (const e of appDay) {
        const p = e.diam && e.length ? { ok: true, length: Number(e.length) } : parsePipeCode(e.code, e.name);
        const len = p.ok ? p.length : 0;
        const cur = appMap.get(e.code) || { code: e.code, name: e.name || e.code, qty: 0, length: len };
        cur.qty += Number(e.qty);
        appMap.set(e.code, cur);
        appTotalQty += Number(e.qty);
        appTotalMeters += Number(e.qty) * len;
      }

      const brMap = new Map();
      for (const r of brDay) {
        const cur = brMap.get(r.code) || { code: r.code, name: r.name, qty: 0, length: r.length };
        cur.qty += Number(r.qty);
        brMap.set(r.code, cur);
        bravoTotalQty += Number(r.qty);
        bravoTotalMeters += Number(r.qty) * r.length;
      }

      const allCodes = [...new Set([...appMap.keys(), ...brMap.keys()])].sort();
      const items = [];
      let dayHasDiff = false;
      for (const code of allCodes) {
        const a = appMap.get(code);
        const b = brMap.get(code);
        const aQty = a ? a.qty : 0;
        const bQty = b ? b.qty : 0;
        const len = a ? a.length : (b ? b.length : 0);
        const deltaQty = aQty - bQty;
        const status = Math.abs(deltaQty) < 0.0001 ? 'MATCH' : (aQty === 0 ? 'MISSING_IN_APP' : (bQty === 0 ? 'MISSING_IN_BRAVO' : 'QTY_DIFF'));
        if (status !== 'MATCH') dayHasDiff = true;
        items.push({
          code,
          name: (b && b.name) || (a && a.name) || code,
          length: len,
          appQty: aQty,
          bravoQty: bQty,
          deltaQty,
          deltaMeters: Math.round(deltaQty * len * 10000) / 10000,
          status,
        });
      }

      const dayAppQty = items.reduce((s, x) => s + x.appQty, 0);
      const dayBrQty = items.reduce((s, x) => s + x.bravoQty, 0);
      const dayAppMeters = Math.round(items.reduce((s, x) => s + x.appQty * x.length, 0) * 10000) / 10000;
      const dayBrMeters = Math.round(items.reduce((s, x) => s + x.bravoQty * x.length, 0) * 10000) / 10000;

      if (dayHasDiff) diffDays++;
      else matchedDays++;

      days.push({
        day: d,
        approvalStatus: dayAppr.status || 'draft',
        status: dayHasDiff ? 'DIFF' : (allCodes.length === 0 ? 'EMPTY' : 'MATCH'),
        appQty: dayAppQty,
        bravoQty: dayBrQty,
        appMeters: dayAppMeters,
        bravoMeters: dayBrMeters,
        items,
      });
    }

    return {
      monthMismatch: bravoParsed && (bravoParsed.year !== year || bravoParsed.month !== month),
      bravoMonth: bravoParsed ? `${String(bravoParsed.month).padStart(2, '0')}/${bravoParsed.year}` : '',
      matchedDays,
      diffDays,
      appTotalQty,
      bravoTotalQty,
      appTotalMeters: Math.round(appTotalMeters * 10000) / 10000,
      bravoTotalMeters: Math.round(bravoTotalMeters * 10000) / 10000,
      deltaQty: appTotalQty - bravoTotalQty,
      deltaMeters: Math.round((appTotalMeters - bravoTotalMeters) * 10000) / 10000,
      days,
      warnings: (bravoParsed && bravoParsed.warnings) || [],
    };
  }

  function colLetter(colNum) {
    let s = '', n = colNum;
    while (n > 0) {
      const mod = (n - 1) % 26;
      s = String.fromCharCode(65 + mod) + s;
      n = Math.floor((n - 1) / 26);
    }
    return s;
  }

  function cloneObj(obj) {
    return obj ? JSON.parse(JSON.stringify(obj)) : undefined;
  }

  function captureRowTemplate(ws, rowNum, maxCol) {
    const row = ws.getRow(rowNum);
    const cells = [];
    for (let c = 1; c <= maxCol; c++) {
      const cell = row.getCell(c);
      cells.push({
        col: c,
        style: cloneObj(cell.style),
        value: typeof cell.value === 'object' && cell.value && cell.value.formula ? null : cell.value,
      });
    }
    return { height: row.height, cells };
  }

  function buildTotCongFormula(batches, attStartCol, rowNum) {
    if (!batches || batches.length === 0) return '0';
    const daySpans = [];
    for (let i = 0; i < batches.length; i++) {
      const col = attStartCol + i;
      const day = batches[i].day;
      const last = daySpans[daySpans.length - 1];
      if (last && last.day === day) last.endCol = col;
      else daySpans.push({ day, startCol: col, endCol: col });
    }
    const terms = [];
    let singleStart = null;
    let singleEnd = null;
    const flushSingles = () => {
      if (singleStart !== null) {
        terms.push(`COUNTIF(${colLetter(singleStart)}${rowNum}:${colLetter(singleEnd)}${rowNum},">0")`);
        singleStart = null;
        singleEnd = null;
      }
    };
    for (const sp of daySpans) {
      if (sp.startCol === sp.endCol) {
        if (singleStart === null) singleStart = sp.startCol;
        singleEnd = sp.endCol;
      } else {
        flushSingles();
        terms.push(`SIGN(COUNTIF(${colLetter(sp.startCol)}${rowNum}:${colLetter(sp.endCol)}${rowNum},">0"))`);
      }
    }
    flushSingles();
    return terms.length > 0 ? terms.join('+') : '0';
  }

  async function exportKhoanCongBuffer({ templateBuffer, year, month, calcResult, workers, settings, entries = [], preparedBy = '' }) {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(templateBuffer);

    const { batches, daysInMonth: dim } = calcResult;
    const activeWorkers = getEffectivePayrollWorkers(workers, entries);
    const W = activeWorkers.length;
    const N = batches.length;
    const mm = String(month).padStart(2, '0');
    const endDateStr = `${String(dim).padStart(2, '0')}/${mm}/${year}`;

    const shKhoan = wb.getWorksheet('lương khoán cống');
    const shTinh = wb.getWorksheet('tính lương cống');
    const sh1 = wb.getWorksheet('Sheet1');

    const row5Tpl = captureRowTemplate(shKhoan, 5, 19);
    const footerTpls = [];
    for (let r = 103; r <= 110; r++) footerTpls.push(captureRowTemplate(shKhoan, r, 19));
    try { shKhoan.unMergeCells('L105:N105'); } catch {}

    shKhoan.getCell('A1').value = `SỐ LƯỢNG CỐNG SẢN XUẤT TÍNH KHOÁN ĐẾN ${endDateStr}`;
    shKhoan.getCell('J4').value = getUnitPrice(0, settings.unitPrices);
    shKhoan.getCell('K4').value = getUnitPrice(1, settings.unitPrices);
    shKhoan.getCell('L4').value = getUnitPrice(2, settings.unitPrices);
    shKhoan.getCell('M4').value = getUnitPrice(3, settings.unitPrices);

    const origKhoanRows = Math.max(shKhoan.rowCount, 120);
    for (let r = 5; r <= origKhoanRows; r++) {
      const row = shKhoan.getRow(r);
      for (let c = 1; c <= 25; c++) row.getCell(c).value = null;
    }
    if (shKhoan.rowCount >= 5) shKhoan.spliceRows(5, shKhoan.rowCount - 4);

    const attStartCol = 3;
    const attEndCol = 2 + N;
    const attEndLet = colLetter(attEndCol);
    const lastEmpRow = 3 + W;
    const empSumRow = 4 + W;
    const hlookupRowIdx = W + 2;

    for (let i = 0; i < N; i++) {
      const r = 5 + i;
      const b = batches[i];
      const row = shKhoan.getRow(r);
      if (row5Tpl.height) row.height = row5Tpl.height;
      for (let c = 1; c <= 18; c++) {
        if (row5Tpl.cells[c - 1].style) row.getCell(c).style = cloneObj(row5Tpl.cells[c - 1].style);
        row.getCell(c).value = null;
      }
      row.getCell(1).value = b.isMain ? Number(b.key) : String(b.key);
      if (b.groups[0]) { row.getCell(2).value = b.groups[0].qty; row.getCell(3).value = b.groups[0].length; }
      if (b.groups[1]) { row.getCell(4).value = b.groups[1].qty; row.getCell(5).value = b.groups[1].length; }
      if (b.groups[2]) { row.getCell(6).value = b.groups[2].qty; row.getCell(7).value = b.groups[2].length; }
      if (b.groups[3]) { row.getCell(8).value = b.groups[3].qty; row.getCell(9).value = b.groups[3].length; }

      row.getCell(10).value = { formula: `B${r}*C${r}` };
      row.getCell(11).value = { formula: `D${r}*E${r}` };
      row.getCell(12).value = { formula: `F${r}*G${r}` };
      row.getCell(13).value = { formula: `H${r}*I${r}` };
      row.getCell(14).value = { formula: `B${r}+D${r}+F${r}+H${r}` };
      row.getCell(15).value = { formula: `SUM(J${r}:M${r})` };
      row.getCell(16).value = { formula: `SUMPRODUCT(J${r}:M${r},$J$4:$M$4)` };
      row.getCell(17).value = { formula: `HLOOKUP(A${r},'tính lương cống'!$C$3:$${attEndLet}$${empSumRow},${hlookupRowIdx},0)` };
      row.getCell(18).value = { formula: `IFERROR(P${r}/Q${r},0)` };
    }

    const lastDataRow = 4 + N;
    const totalRow = lastDataRow + 1;
    const quotaRow = lastDataRow + 2;
    const overRow = lastDataRow + 3;
    const bonusRow = lastDataRow + 4;
    const perEmpBonusRow = lastDataRow + 5;

    footerTpls.forEach((tpl, idx) => {
      const r = totalRow + idx;
      const row = shKhoan.getRow(r);
      if (tpl.height) row.height = tpl.height;
      for (let c = 1; c <= 18; c++) {
        if (tpl.cells[c - 1].style) row.getCell(c).style = cloneObj(tpl.cells[c - 1].style);
        row.getCell(c).value = tpl.cells[c - 1].value;
      }
    });

    [2, 4, 6, 8, 10, 11, 12, 13, 14, 15, 16, 17, 18].forEach((c) => {
      const letC = colLetter(c);
      shKhoan.getRow(totalRow).getCell(c).value = { formula: `SUM(${letC}5:${letC}${lastDataRow})` };
    });
    const totCongColForKhoan = 3 + N;
    const totCongLetForKhoan = colLetter(totCongColForKhoan);
    shKhoan.getRow(quotaRow).getCell(15).value = Number(settings.quotaMeters ?? 1560);
    shKhoan.getRow(overRow).getCell(15).value = { formula: `O${totalRow}-O${quotaRow}` };
    shKhoan.getRow(bonusRow).getCell(15).value = { formula: `IF(O${overRow}>0,O${overRow}*${Number(settings.bonusPerMeter ?? 4500)},0)` };
    shKhoan.getRow(perEmpBonusRow).getCell(15).value = W > 0
      ? { formula: `IF(COUNTIF('tính lương cống'!$${totCongLetForKhoan}$4:$${totCongLetForKhoan}$${lastEmpRow},">0")>0,O${bonusRow}/COUNTIF('tính lương cống'!$${totCongLetForKhoan}$4:$${totCongLetForKhoan}$${lastEmpRow},">0"),0)` }
      : 0;
    const cleanPreparedBy = String(preparedBy ?? '').replace(/^(Kế toán|Quản đốc|QC|GĐ Nhà máy)\s*[-·:]\s*/i, '').trim();
    shKhoan.getRow(totalRow + 6).getCell(3).value = cleanPreparedBy;
    shKhoan.mergeCells(`L${overRow}:N${overRow}`);

    const endKhoanRow = totalRow + footerTpls.length;
    if (shKhoan.rowCount >= endKhoanRow) {
      shKhoan.spliceRows(endKhoanRow, shKhoan.rowCount - endKhoanRow + 1);
    }

    const roleCols = { stt: 1, name: 2, att: 3, totCong: 101, xacNhan: 102, wage: 103, wageSum: 201, bonus: 202, totInc: 203 };
    const styleGrid = {};
    for (const [role, c] of Object.entries(roleCols)) {
      styleGrid[role] = {
        width: shTinh.getColumn(c).width,
        r1: cloneObj(shTinh.getRow(1).getCell(c).style),
        r2: cloneObj(shTinh.getRow(2).getCell(c).style),
        r3: cloneObj(shTinh.getRow(3).getCell(c).style),
        emp: cloneObj(shTinh.getRow(4).getCell(c).style),
        sum: cloneObj(shTinh.getRow(10).getCell(c).style),
        chk: cloneObj(shTinh.getRow(11).getCell(c).style),
      };
    }
    const tinhRowHeights = {
      1: shTinh.getRow(1).height, 2: shTinh.getRow(2).height, 3: shTinh.getRow(3).height,
      emp: shTinh.getRow(4).height, sum: shTinh.getRow(10).height, chk: shTinh.getRow(11).height,
    };

    for (const m of [...(shTinh.model.merges || [])]) {
      try { shTinh.unMergeCells(m); } catch {}
    }
    for (let r = 1; r <= shTinh.rowCount; r++) {
      const row = shTinh.getRow(r);
      for (let c = 1; c <= 210; c++) row.getCell(c).value = null;
    }

    const totCongCol = 3 + N;
    const xacNhanCol = 4 + N;
    const wageStartCol = 5 + N;
    const wageEndCol = 4 + 2 * N;
    const wageSumCol = 5 + 2 * N;
    const bonusCol = 6 + 2 * N;
    const totIncCol = 7 + 2 * N;

    const totCongLet = colLetter(totCongCol);
    const xacNhanLet = colLetter(xacNhanCol);
    const wageStartLet = colLetter(wageStartCol);
    const wageEndLet = colLetter(wageEndCol);
    const wageSumLet = colLetter(wageSumCol);
    const bonusLet = colLetter(bonusCol);
    const totIncLet = colLetter(totIncCol);

    function getRoleForCol(c) {
      if (c === 1) return 'stt';
      if (c === 2) return 'name';
      if (c >= attStartCol && c <= attEndCol) return 'att';
      if (c === totCongCol) return 'totCong';
      if (c === xacNhanCol) return 'xacNhan';
      if (c >= wageStartCol && c <= wageEndCol) return 'wage';
      if (c === wageSumCol) return 'wageSum';
      if (c === bonusCol) return 'bonus';
      if (c === totIncCol) return 'totInc';
      return null;
    }

    for (let c = 1; c <= totIncCol; c++) {
      const role = getRoleForCol(c);
      if (role && styleGrid[role].width) shTinh.getColumn(c).width = styleGrid[role].width;
    }
    if (205 > totIncCol) shTinh.spliceColumns(totIncCol + 1, 205 - totIncCol);

    [1, 2, 3].forEach((r) => {
      const row = shTinh.getRow(r);
      if (tinhRowHeights[r]) row.height = tinhRowHeights[r];
      for (let c = 1; c <= totIncCol; c++) {
        const st = styleGrid[getRoleForCol(c)][`r${r}`];
        if (st) row.getCell(c).style = cloneObj(st);
      }
    });
    for (let eIdx = 0; eIdx < W; eIdx++) {
      const r = 4 + eIdx;
      const row = shTinh.getRow(r);
      if (tinhRowHeights.emp) row.height = tinhRowHeights.emp;
      for (let c = 1; c <= totIncCol; c++) {
        const st = styleGrid[getRoleForCol(c)].emp;
        if (st) row.getCell(c).style = cloneObj(st);
      }
    }
    const sumRowObj = shTinh.getRow(empSumRow);
    if (tinhRowHeights.sum) sumRowObj.height = tinhRowHeights.sum;
    for (let c = 1; c <= totIncCol; c++) {
      const st = styleGrid[getRoleForCol(c)].sum;
      if (st) sumRowObj.getCell(c).style = cloneObj(st);
    }
    const chkRowObj = shTinh.getRow(empSumRow + 1);
    if (tinhRowHeights.chk) chkRowObj.height = tinhRowHeights.chk;
    for (let c = 1; c <= totIncCol; c++) {
      const st = styleGrid[getRoleForCol(c)].chk;
      if (st) chkRowObj.getCell(c).style = cloneObj(st);
    }
    if (shTinh.rowCount > empSumRow + 1) shTinh.spliceRows(empSumRow + 2, shTinh.rowCount - (empSumRow + 1));

    shTinh.getCell('A1').value = 'CÔNG KHOÁN ĐỘI CỐNG';
    shTinh.getCell('B1').value = `CÔNG KHOÁN CỐNG THÁNG ${mm}/${year}`;
    shTinh.getCell('B2').value = 'HỌ VÀ TÊN';
    shTinh.getCell('C2').value = 'CÔNG';
    shTinh.getCell(`${totCongLet}2`).value = 'TỔNG\nCÔNG';
    shTinh.getCell(`${xacNhanLet}2`).value = 'Xác nhận';
    shTinh.getCell(`${wageStartLet}2`).value = 'LƯƠNG';
    shTinh.getCell(`${wageSumLet}2`).value = 'LƯƠNG KHOÁN';
    shTinh.getCell(`${bonusLet}2`).value = 'Lương vượt năng suất';
    shTinh.getCell(`${totIncLet}2`).value = 'TỔNG THU NHẬP';
    shTinh.getCell('A3').value = 'STT';
    shTinh.getCell(`A${empSumRow}`).value = ' TỔNG ';

    for (let i = 0; i < N; i++) {
      const b = batches[i];
      const cAtt = attStartCol + i;
      const cAttLet = colLetter(cAtt);
      const cWage = wageStartCol + i;
      const cWageLet = colLetter(cWage);
      const keyVal = b.isMain ? Number(b.key) : String(b.key);

      shTinh.getRow(3).getCell(cAtt).value = keyVal;
      shTinh.getRow(3).getCell(cWage).value = keyVal;

      for (let eIdx = 0; eIdx < W; eIdx++) {
        const r = 4 + eIdx;
        const w = activeWorkers[eIdx];
        const attVal = b.attendance[w.id] || 0;
        shTinh.getRow(r).getCell(cAtt).value = attVal > 0 ? attVal : null;
        shTinh.getRow(r).getCell(cWage).value = {
          formula: `IF(${cAttLet}${r}>0,${cAttLet}${r}*SUMIFS('lương khoán cống'!$R:$R,'lương khoán cống'!$A:$A,'tính lương cống'!${cWageLet}$3),0)`,
        };
      }
      shTinh.getRow(empSumRow).getCell(cAtt).value = { formula: `SUM(${cAttLet}4:${cAttLet}${lastEmpRow})` };
      shTinh.getRow(empSumRow).getCell(cWage).value = { formula: `SUM(${cWageLet}4:${cWageLet}${lastEmpRow})` };
    }

    const minWage = Number(settings.minMonthlyWage ?? DEFAULT_SETTINGS.minMonthlyWage) || 0;
    for (let eIdx = 0; eIdx < W; eIdx++) {
      const r = 4 + eIdx;
      const w = activeWorkers[eIdx];
      shTinh.getRow(r).getCell(1).value = eIdx + 1;
      shTinh.getRow(r).getCell(2).value = w.name;
      shTinh.getRow(r).getCell(totCongCol).value = {
        formula: buildTotCongFormula(batches, attStartCol, r),
      };
      shTinh.getRow(r).getCell(wageSumCol).value = N > 0
        ? { formula: `SUM(${wageStartLet}${r}:${wageEndLet}${r})` }
        : 0;
      shTinh.getRow(r).getCell(bonusCol).value = {
        formula: `IF(AND(${totCongLet}${r}>0,'lương khoán cống'!$O$${bonusRow}>0),'lương khoán cống'!$O$${bonusRow}/COUNTIF($${totCongLet}$4:$${totCongLet}$${lastEmpRow},">0"),0)`,
      };
      shTinh.getRow(r).getCell(totIncCol).value = minWage > 0
        ? { formula: `IF(${totCongLet}${r}>0,MAX(${minWage},${wageSumLet}${r}+${bonusLet}${r}),${wageSumLet}${r}+${bonusLet}${r})` }
        : { formula: `${wageSumLet}${r}+${bonusLet}${r}` };
    }

    shTinh.getRow(empSumRow).getCell(totCongCol).value = { formula: `SUM(${totCongLet}4:${totCongLet}${lastEmpRow})` };
    shTinh.getRow(empSumRow).getCell(wageSumCol).value = { formula: `SUM(${wageSumLet}4:${wageSumLet}${lastEmpRow})` };
    shTinh.getRow(empSumRow).getCell(bonusCol).value = { formula: `SUM(${bonusLet}4:${bonusLet}${lastEmpRow})` };
    shTinh.getRow(empSumRow).getCell(totIncCol).value = { formula: `SUM(${totIncLet}4:${totIncLet}${lastEmpRow})` };

    shTinh.getRow(empSumRow + 1).getCell(wageSumCol).value = { formula: `${wageSumLet}${empSumRow}-'lương khoán cống'!P${totalRow}` };
    shTinh.getRow(empSumRow + 1).getCell(bonusCol).value = { formula: `${bonusLet}${empSumRow}-'lương khoán cống'!O${bonusRow}` };

    shTinh.mergeCells(`B1:${totCongLet}1`);
    shTinh.mergeCells('B2:B3');
    if (attEndCol > attStartCol) shTinh.mergeCells(`C2:${attEndLet}2`);
    shTinh.mergeCells(`${totCongLet}2:${totCongLet}3`);
    shTinh.mergeCells(`${xacNhanLet}2:${xacNhanLet}3`);
    if (wageEndCol > wageStartCol) shTinh.mergeCells(`${wageStartLet}2:${wageEndLet}2`);
    shTinh.mergeCells(`${wageSumLet}2:${wageSumLet}3`);
    shTinh.mergeCells(`${bonusLet}2:${bonusLet}3`);
    shTinh.mergeCells(`${totIncLet}2:${totIncLet}3`);
    shTinh.mergeCells(`A${empSumRow}:B${empSumRow}`);

    if (sh1) {
      for (const m of ['B37:C37', 'B40:C40', 'B73:C73', 'B83:C83']) {
        try { sh1.unMergeCells(m); } catch {}
      }
      for (let r = 1; r <= 6; r++) {
        sh1.getRow(r).getCell(8).value = null;
        sh1.getRow(r).getCell(9).value = null;
        sh1.getRow(r).getCell(10).value = null;
      }
      if (sh1.rowCount >= 11) sh1.spliceRows(11, sh1.rowCount - 10);

      const byCode = new Map();
      const byDiam = new Map();
      for (const e of entries) {
        if (!e.qty || Number(e.qty) <= 0) continue;
        const cur = byCode.get(e.code) || { code: e.code, name: e.name || e.code, dvt: 'Cái', qty: 0, length: Number(e.length) };
        cur.qty += Number(e.qty);
        byCode.set(e.code, cur);

        const dm = Number(e.diam);
        const dmCur = byDiam.get(dm) || { qty: 0, meters: 0 };
        dmCur.qty += Number(e.qty);
        dmCur.meters += Number(e.qty) * Number(e.length);
        byDiam.set(dm, dmCur);
      }

      let dr = 1;
      for (const dm of [...byDiam.keys()].sort((a, b) => a - b)) {
        const info = byDiam.get(dm);
        sh1.getRow(dr).getCell(8).value = dm;
        sh1.getRow(dr).getCell(9).value = info.qty;
        sh1.getRow(dr).getCell(10).value = Math.round(info.meters * 10000) / 10000;
        dr++;
      }
      let sr = 11;
      for (const item of [...byCode.values()].sort((a, b) => a.code.localeCompare(b.code))) {
        sh1.getRow(sr).getCell(1).value = item.code;
        sh1.getRow(sr).getCell(2).value = item.name;
        sh1.getRow(sr).getCell(3).value = item.dvt;
        sh1.getRow(sr).getCell(4).value = item.qty;
        sh1.getRow(sr).getCell(5).value = item.length;
        sh1.getRow(sr).getCell(6).value = { formula: `D${sr}*E${sr}` };
        sr++;
      }
      const lastS1 = Math.max(11, sr - 1);
      sh1.getRow(9).getCell(4).value = { formula: `SUBTOTAL(9,D10:D${lastS1})` };
      sh1.getRow(9).getCell(6).value = { formula: `SUBTOTAL(9,F10:F${lastS1})` };
      sh1.getRow(10).getCell(4).value = { formula: `SUBTOTAL(9,D11:D${lastS1})` };
      sh1.getRow(10).getCell(6).value = { formula: `SUBTOTAL(9,F11:F${lastS1})` };
    }

    return await wb.xlsx.writeBuffer();
  }

  return {
    DEFAULT_WORKERS,
    DEFAULT_SETTINGS,
    ROLE_META,
    ROLE_OPERATORS,
    KNOWN_PIPE_CODES,
    authenticateUser,
    getGroupIndex,
    getGroupLabel,
    getUnitPrice,
    buildCustomPipe,
    parsePipeCode,
    parseBravoArrayBuffer,
    calculateMonth,
    reconcileWithBravo,
    exportKhoanCongBuffer,
  };
});
