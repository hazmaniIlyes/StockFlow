import { useMemo, useState, useCallback } from 'react';

import Box from '@mui/material/Box';
import Chip from '@mui/material/Chip';
import Grid from '@mui/material/Grid';
import Button from '@mui/material/Button';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';

import {
  isDateInRange,
  calcProfitMetrics,
  toLocalISODate,
  normalizeDateString,
} from 'src/utils/profit';

import { DashboardContent } from 'src/layouts/dashboard';
import { useClients, useExpenses, useInventory, useSuppliers, useTranslation } from 'src/contexts';

import { Iconify } from 'src/components/iconify';

import { useInvoices } from 'src/sections/sales/context';

import { ReportsSummaryCards } from '../reports-summary-cards';
import { ReportsBreakdownTabs } from '../reports-breakdown-tabs';
import { ReportsProfitMarginChart } from '../reports-profit-margin-chart';
import { ReportsRevenueExpensesChart } from '../reports-revenue-expenses-chart';

// ======================================================================

type DatePreset = 'today' | 'this-month' | 'last-month' | 'this-year' | 'all';

function getPresetRange(preset: DatePreset): { startDate: string; endDate: string } {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();

  if (preset === 'today') {
    const today = toLocalISODate(now);
    return { startDate: today, endDate: today };
  }
  if (preset === 'this-month') {
    return {
      startDate: toLocalISODate(new Date(y, m, 1)),
      endDate: toLocalISODate(new Date(y, m + 1, 0)),
    };
  }
  if (preset === 'last-month') {
    return {
      startDate: toLocalISODate(new Date(y, m - 1, 1)),
      endDate: toLocalISODate(new Date(y, m, 0)),
    };
  }
  if (preset === 'this-year') {
    return {
      startDate: `${y}-01-01`,
      endDate: `${y}-12-31`,
    };
  }
  return { startDate: '', endDate: '' };
}

// ======================================================================

export function ReportsView() {
  const defaultRange = useMemo(() => getPresetRange('this-month'), []);
  const [startDate, setStartDate] = useState(defaultRange.startDate);
  const [endDate, setEndDate] = useState(defaultRange.endDate);
  const [appliedRange, setAppliedRange] = useState(defaultRange);
  const [dateError, setDateError] = useState('');
  const { t, language, dir } = useTranslation();

  const handleDateChange = (nextStart: string, nextEnd: string) => {
    setStartDate(nextStart);
    setEndDate(nextEnd);
    if (nextStart && nextEnd && nextStart > nextEnd) {
      setDateError(t('reports.invalidDateRange'));
      return;
    }
    setDateError('');
    setAppliedRange({ startDate: nextStart, endDate: nextEnd });
  };

  const handlePresetClick = (preset: DatePreset) => {
    const next = getPresetRange(preset);
    setStartDate(next.startDate);
    setEndDate(next.endDate);
    setDateError('');
    setAppliedRange(next);
  };

  const activePreset = useMemo<DatePreset | null>(() => {
    const presets: DatePreset[] = ['today', 'this-month', 'last-month', 'this-year', 'all'];
    return (
      presets.find((p) => {
        const r = getPresetRange(p);
        return r.startDate === appliedRange.startDate && r.endDate === appliedRange.endDate;
      }) ?? null
    );
  }, [appliedRange]);

  const rangeLabel = useMemo(() => {
    if (!appliedRange.startDate && !appliedRange.endDate) return t('reports.allTime');
    return `${appliedRange.startDate || '...'} → ${appliedRange.endDate || '...'}`;
  }, [appliedRange, t]);

  // Get data from contexts
  const { invoices } = useInvoices();
  const { clients } = useClients();
  const { suppliers } = useSuppliers();
  const { expenses } = useExpenses();
  const { products } = useInventory();

  // Filter data by applied range (timezone-safe, end date inclusive)
  const filteredInvoices = useMemo(
    () => invoices.filter((i) => isDateInRange(i.createdAt, appliedRange.startDate, appliedRange.endDate)),
    [invoices, appliedRange]
  );
  const filteredExpenses = useMemo(
    () => expenses.filter((e) => isDateInRange(e.date, appliedRange.startDate, appliedRange.endDate)),
    [expenses, appliedRange]
  );

  // Summary metrics using shared profit helper
  const summary = useMemo(() => {
    const { revenueHT, cogs, grossProfit } = calcProfitMetrics(filteredInvoices, products);
    const operatingExpenses = filteredExpenses.reduce((s, e) => s + e.amount, 0);
    const netProfit = grossProfit - operatingExpenses;
    const clientReceivables = clients.reduce((s, c) => s + (c.remainingBalance || 0), 0);
    const supplierPayables = suppliers.reduce((s, sp) => s + (sp.totalOwed || 0), 0);
    const outstandingBalance = clientReceivables - supplierPayables;

    return { revenueHT, cogs, grossProfit, operatingExpenses, netProfit, outstandingBalance };
  }, [filteredInvoices, filteredExpenses, products, suppliers, clients]);

  // Monthly data for charts — grouped by real YYYY-MM inside the selected range
  const monthlyData = useMemo(() => {
    const dateLocale = language === 'ar' ? 'ar-DZ' : language === 'fr' ? 'fr-FR' : 'en-US';
    const monthInvoicesMap = new Map<string, typeof filteredInvoices>();
    const monthExpensesMap = new Map<string, number>();

    filteredInvoices.forEach((inv) => {
      const norm = normalizeDateString(inv.createdAt);
      if (!norm) return;
      const ym = norm.slice(0, 7);
      const list = monthInvoicesMap.get(ym) ?? [];
      list.push(inv);
      monthInvoicesMap.set(ym, list);
    });

    filteredExpenses.forEach((exp) => {
      const norm = normalizeDateString(exp.date);
      if (!norm) return;
      const ym = norm.slice(0, 7);
      monthExpensesMap.set(ym, (monthExpensesMap.get(ym) ?? 0) + exp.amount);
    });

    const allMonths = Array.from(
      new Set([...monthInvoicesMap.keys(), ...monthExpensesMap.keys()])
    ).sort((a, b) => a.localeCompare(b));

    const categories: string[] = [];
    const revenueSeries: number[] = [];
    const expensesSeries: number[] = [];
    const grossProfitSeries: number[] = [];
    const profitMargin: number[] = [];

    allMonths.forEach((ym) => {
      const [yStr, mStr] = ym.split('-');
      const label = new Intl.DateTimeFormat(dateLocale, { month: 'short', year: 'numeric' }).format(
        new Date(Number(yStr), Number(mStr) - 1, 1)
      );
      const monthInvoices = monthInvoicesMap.get(ym) ?? [];
      const { revenueHT, grossProfit } = calcProfitMetrics(monthInvoices, products);
      const opExp = monthExpensesMap.get(ym) ?? 0;

      categories.push(label);
      revenueSeries.push(revenueHT);
      expensesSeries.push(opExp);
      grossProfitSeries.push(grossProfit);
      profitMargin.push(revenueHT > 0 ? (grossProfit / revenueHT) * 100 : 0);
    });

    return {
      categories,
      revenueSeries,
      expensesSeries,
      grossProfitSeries,
      profitMargin,
    };
  }, [filteredInvoices, filteredExpenses, products, language]);

  // ── PDF Preview (opens in new tab → browser prints to PDF) ──────────────
  const buildReportHtml = useCallback(() => {
    const isRTL = dir === 'rtl';
    const numLocale = language === 'ar' ? 'ar-DZ' : 'fr-DZ';
    const dateLocale = language === 'ar' ? 'ar-DZ' : language === 'fr' ? 'fr-FR' : 'en-GB';
    const fmt = (n: number) => `${Math.round(n).toLocaleString(numLocale)} DA`;
    const fmtDate = (dateStr: string) => { const d = new Date(dateStr); return isNaN(d.getTime()) ? dateStr : d.toLocaleDateString(dateLocale); };
    const pct = (n: number, of: number) => (of > 0 ? `${((n / of) * 100).toFixed(1)}%` : '0%');

    const statusBadge = (cls: string, label: string) =>
      `<span class="badge ${cls}">${label}</span>`;

    const salesRows = filteredInvoices
      .map(
        (inv) =>
          `<tr>
            <td>${inv.invoiceNumber}</td><td>${inv.client.name}</td><td>${fmtDate(inv.createdAt)}</td>
            <td class="num">${fmt(inv.total)}</td><td class="num">${fmt(inv.amountPaid)}</td>
            <td class="num">${fmt(inv.amountDue)}</td>
            <td class="ctr">${statusBadge(inv.status === 'paid' ? 'paid' : inv.status === 'partly-paid' ? 'partial' : 'unpaid', inv.status === 'paid' ? t('reports.paid') : inv.status === 'partly-paid' ? t('reports.partial') : t('reports.unpaid'))}</td>
          </tr>`
      )
      .join('');
    const salesTotals = [
      filteredInvoices.reduce((s, i) => s + i.total, 0),
      filteredInvoices.reduce((s, i) => s + i.amountPaid, 0),
      filteredInvoices.reduce((s, i) => s + i.amountDue, 0),
    ];

    const clientsSorted = [...clients].sort((a, b) => b.remainingBalance - a.remainingBalance);
    const clientRows = clientsSorted
      .map(
        (c) =>
          `<tr>
            <td>${c.name}</td><td>${c.phone}</td>
            <td class="num">${fmt(c.totalPurchases)}</td><td class="num">${fmt(c.totalPaid)}</td>
            <td class="num">${fmt(c.remainingBalance)}</td>
            <td class="ctr">${statusBadge(c.status === 'paid' ? 'paid' : 'unpaid', c.status === 'paid' ? t('reports.paid') : t('reports.unpaid'))}</td>
          </tr>`
      )
      .join('');
    const clientTotals = [
      clients.reduce((s, c) => s + c.totalPurchases, 0),
      clients.reduce((s, c) => s + c.totalPaid, 0),
      clients.reduce((s, c) => s + c.remainingBalance, 0),
    ];

    const suppliersSorted = [...suppliers].sort((a, b) => b.totalOwed - a.totalOwed);
    const supplierRows = suppliersSorted
      .map(
        (sp) =>
          `<tr>
            <td>${sp.name}</td><td>${sp.email}</td>
            <td class="num">${fmt(sp.totalPurchased)}</td><td class="num">${fmt(sp.totalPaid)}</td>
            <td class="num">${fmt(sp.totalOwed)}</td>
            <td class="ctr">${statusBadge(sp.totalOwed === 0 ? 'paid' : 'unpaid', sp.totalOwed === 0 ? t('reports.settled') : t('reports.owing'))}</td>
          </tr>`
      )
      .join('');
    const suppTotals = [
      suppliers.reduce((s, sp) => s + sp.totalPurchased, 0),
      suppliers.reduce((s, sp) => s + sp.totalPaid, 0),
      suppliers.reduce((s, sp) => s + sp.totalOwed, 0),
    ];

    const expCatMap2 = new Map<string, { total: number; count: number }>();
    filteredExpenses.forEach((e) => {
      const ex = expCatMap2.get(e.category);
      if (ex) { ex.total += e.amount; ex.count += 1; }
      else expCatMap2.set(e.category, { total: e.amount, count: 1 });
    });
    const expCats2 = Array.from(expCatMap2.entries()).sort((a, b) => b[1].total - a[1].total);
    const expGrandTotal2 = expCats2.reduce((s, [, v]) => s + v.total, 0);
    const expRows = expCats2
      .map(([label, v]) => `<tr><td>${label}</td><td class="ctr">${v.count}</td><td class="num">${fmt(v.total)}</td><td class="num">${pct(v.total, expGrandTotal2)}</td></tr>`)
      .join('');

    const invCatMap = new Map<string, { items: number; stock: number; cost: number; retail: number }>();
    products.forEach((p) => {
      const ex = invCatMap.get(p.category);
      if (ex) {
        ex.items += 1; ex.stock += p.stock;
        ex.cost += p.stock * p.buyingPrice; ex.retail += p.stock * p.sellPrice;
      } else {
        invCatMap.set(p.category, { items: 1, stock: p.stock, cost: p.stock * p.buyingPrice, retail: p.stock * p.sellPrice });
      }
    });
    const invCats = Array.from(invCatMap.entries()).sort((a, b) => b[1].retail - a[1].retail);
    const invTotals = invCats.reduce((acc, [, v]) => ({
      items: acc.items + v.items, stock: acc.stock + v.stock,
      cost: acc.cost + v.cost, retail: acc.retail + v.retail,
    }), { items: 0, stock: 0, cost: 0, retail: 0 });
    const invRows = invCats
      .map(([cat, v]) => `<tr><td>${cat}</td><td class="ctr">${v.items}</td><td class="ctr">${v.stock}</td><td class="num">${fmt(v.cost)}</td><td class="num">${fmt(v.retail)}</td><td class="num">${fmt(v.retail - v.cost)}</td></tr>`)
      .join('');

    const monthRows = monthlyData.categories
      .map(
        (m, i) =>
          `<tr><td>${m}</td><td class="num">${fmt(monthlyData.revenueSeries[i])}</td><td class="num">${fmt(monthlyData.expensesSeries[i])}</td><td class="num">${fmt(monthlyData.grossProfitSeries[i])}</td></tr>`
      )
      .join('');

    const section = (title: string, content: string, pageBreak = false) =>
      `<div class="section${pageBreak ? ' break' : ''}"><h2 class="sec-title">${title}</h2>${content}</div>`;

    const table = (head: string, body: string, foot = '') =>
      `<table><thead><tr>${head}</tr></thead><tbody>${body}</tbody>${foot ? `<tfoot><tr>${foot}</tr></tfoot>` : ''}</table>`;

    const th = (label: string, cls = '') => `<th${cls ? ` class="${cls}"` : ''}>${label}</th>`;
    const tf = (val: string, cls = '') => `<td${cls ? ` class="${cls}"` : ''}><strong>${val}</strong></td>`;

    const html = `<!DOCTYPE html>
<html lang="${language}" dir="${isRTL ? 'rtl' : 'ltr'}">
<head>
  <meta charset="UTF-8">
  <title>${t('reports.title')} — ${rangeLabel}</title>
  <style>
    *{margin:0;padding:0;box-sizing:border-box}
    body{font-family:'Segoe UI',Arial,sans-serif;background:#f5f5f5;color:#212b36;font-size:12px;padding-bottom:64px}
    .page{background:#fff;max-width:1100px;margin:24px auto;box-shadow:0 2px 20px rgba(0,0,0,.12);border-radius:8px;overflow:hidden}
    .cover{background:linear-gradient(135deg,#1565c0 0%,#42a5f5 100%);padding:40px;color:#fff;display:flex;justify-content:space-between;align-items:flex-end;flex-wrap:wrap;gap:12px}
    .cover h1{font-size:26px;font-weight:700;margin-bottom:6px}
    .cover p{font-size:13px;opacity:.85}
    .cover .meta{text-align:${isRTL ? 'start' : 'end'};font-size:12px;opacity:.8}
    .content{padding:32px 40px}
    .kpi-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:16px;margin-bottom:8px}
    @media(max-width:700px){.kpi-grid{grid-template-columns:repeat(2,1fr)}}
    .kpi{padding:16px;border-radius:8px;border:1px solid #e0e0e0;text-align:center}
    .kpi .lbl{font-size:10px;color:#637381;margin-bottom:4px;text-transform:uppercase;letter-spacing:.5px}
    .kpi .val{font-size:17px;font-weight:700}
    .kpi.blue{border-color:#1976d2;background:#e3f2fd}.kpi.blue .val{color:#1565c0}
    .kpi.red{border-color:#d32f2f;background:#ffebee}.kpi.red .val{color:#c62828}
    .kpi.green{border-color:#388e3c;background:#e8f5e9}.kpi.green .val{color:#2e7d32}
    .kpi.orange{border-color:#f57c00;background:#fff3e0}.kpi.orange .val{color:#e65100}
    .section{margin-bottom:32px}
    .break{page-break-before:always;padding-top:24px}
    .sec-title{font-size:14px;font-weight:600;color:#1565c0;margin-bottom:10px;padding-bottom:6px;border-bottom:2px solid #1565c0}
    table{width:100%;border-collapse:collapse;font-size:11px}
    thead th{background:#1565c0;color:#fff;padding:8px 10px;font-weight:600}
    thead th.num{text-align:${isRTL ? 'start' : 'end'}}
    thead th.ctr{text-align:center}
    tbody td{padding:7px 10px;border-bottom:1px solid #f0f0f0}
    tbody tr:nth-child(even){background:#fafafa}
    tbody td.num{text-align:${isRTL ? 'start' : 'end'}}
    tbody td.ctr{text-align:center}
    tfoot td{padding:8px 10px;border-top:2px solid #90caf9;background:#e3f2fd}
    tfoot td.num{text-align:${isRTL ? 'start' : 'end'}}
    .badge{display:inline-block;padding:2px 8px;border-radius:10px;font-size:10px;font-weight:600}
    .badge.paid{background:#e8f5e9;color:#2e7d32}
    .badge.unpaid{background:#ffebee;color:#c62828}
    .badge.partial{background:#fff3e0;color:#e65100}
    .print-bar{position:fixed;bottom:0;left:0;right:0;background:#fff;border-top:1px solid #e0e0e0;padding:12px 24px;display:flex;gap:12px;justify-content:flex-end;box-shadow:0 -2px 8px rgba(0,0,0,.1);z-index:99}
    .btn{padding:10px 24px;border-radius:8px;border:none;cursor:pointer;font-size:13px;font-weight:600}
    .btn-primary{background:#1565c0;color:#fff}
    .btn-secondary{background:#f5f5f5;color:#637381;border:1px solid #e0e0e0}
    .btn-outline{background:#fff;color:#1565c0;border:1px solid #1565c0}
    @media print{
      body{background:#fff;padding-bottom:0}
      .page{box-shadow:none;margin:0;border-radius:0;max-width:100%}
      .cover,.kpi,.badge{-webkit-print-color-adjust:exact;print-color-adjust:exact}
      thead th{-webkit-print-color-adjust:exact;print-color-adjust:exact}
      tfoot td{-webkit-print-color-adjust:exact;print-color-adjust:exact}
      tbody tr:nth-child(even){-webkit-print-color-adjust:exact;print-color-adjust:exact}
      .print-bar{display:none}
    }
  </style>
</head>
<body>
<div class="page">
  <div class="cover">
    <div>
      <h1>${t('reports.title')}</h1>
      <p dir="ltr" style="unicode-bidi:isolate">${rangeLabel}</p>
    </div>
    <div class="meta">
      <p>${t('common.date')}: ${new Date().toLocaleDateString(dateLocale)}</p>
    </div>
  </div>
  <div class="content">
    ${section(
      '',
      `<div class="kpi-grid">
        <div class="kpi blue"><div class="lbl">${t('reports.totalRevenue')}</div><div class="val">${fmt(summary.revenueHT)}</div></div>
        <div class="kpi blue"><div class="lbl">${t('reports.cogs')}</div><div class="val">${fmt(summary.cogs)}</div></div>
        <div class="kpi ${summary.grossProfit >= 0 ? 'green' : 'red'}"><div class="lbl">${t('reports.grossProfit')}</div><div class="val">${fmt(summary.grossProfit)}</div></div>
        <div class="kpi orange"><div class="lbl">${t('reports.operatingExpenses')}</div><div class="val">${fmt(summary.operatingExpenses)}</div></div>
        <div class="kpi ${summary.netProfit >= 0 ? 'green' : 'red'}"><div class="lbl">${t('reports.netProfit')}</div><div class="val">${fmt(summary.netProfit)}</div></div>
        <div class="kpi orange"><div class="lbl">${t('reports.outstandingBalance')}</div><div class="val">${fmt(summary.outstandingBalance)}</div></div>
      </div>`
    )}
    ${section(t('reports.revenueVsExpenses'), table(
      th(t('common.month')) + th(t('reports.revenue'), 'num') + th(t('reports.operatingExpenses'), 'num') + th(t('reports.grossProfit'), 'num'),
      monthRows
    ))}
    ${section(t('reports.salesReport'), table(
      th(t('reports.invoiceNumber')) + th(t('reports.client')) + th(t('common.date')) + th(t('common.total'), 'num') + th(t('reports.paid'), 'num') + th(t('reports.due'), 'num') + th(t('common.status'), 'ctr'),
      salesRows,
      tf(`${t('common.total')} (${filteredInvoices.length})`) + tf('') + tf('') + tf(fmt(salesTotals[0]), 'num') + tf(fmt(salesTotals[1]), 'num') + tf(fmt(salesTotals[2]), 'num') + tf('')
    ), true)}
    ${section(t('reports.clientBalances'), table(
      th(t('reports.client')) + th(t('common.phone')) + th(t('reports.totalPurchases'), 'num') + th(t('reports.totalPaid'), 'num') + th(t('reports.remaining'), 'num') + th(t('common.status'), 'ctr'),
      clientRows,
      tf(`${t('common.total')} (${clients.length})`) + tf('') + tf(fmt(clientTotals[0]), 'num') + tf(fmt(clientTotals[1]), 'num') + tf(fmt(clientTotals[2]), 'num') + tf('')
    ), true)}
    ${section(t('reports.supplierBalances'), table(
      th(t('reports.supplier')) + th(t('common.email')) + th(t('reports.totalPurchased'), 'num') + th(t('reports.totalPaid'), 'num') + th(t('reports.owed'), 'num') + th(t('common.status'), 'ctr'),
      supplierRows,
      tf(`${t('common.total')} (${suppliers.length})`) + tf('') + tf(fmt(suppTotals[0]), 'num') + tf(fmt(suppTotals[1]), 'num') + tf(fmt(suppTotals[2]), 'num') + tf('')
    ), true)}
    ${section(t('reports.expenses'), table(
      th(t('common.category')) + th(t('reports.transactions'), 'ctr') + th(t('common.total'), 'num') + th(t('reports.percentOfTotal'), 'num'),
      expRows,
      tf(t('reports.grandTotal')) + tf(String(filteredExpenses.length), 'ctr') + tf(fmt(expGrandTotal2), 'num') + tf('100%', 'num')
    ), true)}
    ${section(t('reports.inventoryValuation'), table(
      th(t('common.category')) + th(t('reports.products'), 'ctr') + th(t('reports.totalStock'), 'ctr') + th(t('reports.costValue'), 'num') + th(t('reports.retailValue'), 'num') + th(t('reports.potentialProfit'), 'num'),
      invRows,
      tf(t('common.total')) + tf(String(invTotals.items), 'ctr') + tf(String(invTotals.stock), 'ctr') + tf(fmt(invTotals.cost), 'num') + tf(fmt(invTotals.retail), 'num') + tf(fmt(invTotals.retail - invTotals.cost), 'num')
    ), true)}
  </div>
</div>
</body>
</html>`;

    return html;
  }, [t, language, dir, rangeLabel, summary, monthlyData, filteredInvoices, filteredExpenses, clients, suppliers, products]);

  const handlePrintPdf = useCallback(() => {
    const printBar = `<div class="print-bar">
  <button class="btn btn-secondary" onclick="window.close()">${t('common.cancel')}</button>
  <button class="btn btn-primary" onclick="window.print()">${t('common.print')}</button>
</div>`;
    const win = window.open('', '_blank');
    if (!win) return;
    win.document.write(buildReportHtml().replace('</body>', printBar + '</body>'));
    win.document.close();
  }, [buildReportHtml, t]);

  const handleSavePdf = useCallback(() => {
    const html = buildReportHtml();
    const db = (window as any).database;
    if (db?.savePdf) {
      db.savePdf(html, 'reports');
    } else {
      const win = window.open('', '_blank');
      if (!win) return;
      win.document.write(html);
      win.document.close();
      win.print();
    }
  }, [buildReportHtml]);

  return (
    <DashboardContent maxWidth="xl">
      {/* Header */}
      <Box
        sx={{
          display: 'flex',
          alignItems: { xs: 'flex-start', md: 'center' },
          justifyContent: 'space-between',
          mb: 2,
          flexWrap: 'wrap',
          gap: 2,
        }}
      >
        <Typography variant="h4">{t('reports.title')}</Typography>

        <Box sx={{ display: 'flex', gap: 1.5, alignItems: 'center', flexWrap: 'wrap' }}>
          <TextField
            type="date"
            size="small"
            label={t('reports.fromDate')}
            value={startDate}
            onChange={(e) => handleDateChange(e.target.value, endDate)}
            slotProps={{ inputLabel: { shrink: true } }}
            error={!!dateError}
            sx={{ width: 165 }}
          />
          <TextField
            type="date"
            size="small"
            label={t('reports.toDate')}
            value={endDate}
            onChange={(e) => handleDateChange(startDate, e.target.value)}
            slotProps={{ inputLabel: { shrink: true } }}
            error={!!dateError}
            sx={{ width: 165 }}
          />

          <Button
            variant="outlined"
            startIcon={<Iconify icon="solar:printer-bold-duotone" width={20} />}
            onClick={handlePrintPdf}
          >
            {t('common.print')}
          </Button>
          <Button
            variant="contained"
            startIcon={<Iconify icon="solar:document-bold-duotone" width={20} />}
            onClick={handleSavePdf}
          >
            {t('common.saveAsPdf')}
          </Button>
        </Box>
      </Box>

      {/* Quick Preset Chips & Validation Error */}
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap', mb: { xs: 3, md: 4 } }}>
        {(
          [
            { key: 'today', label: t('reports.today') },
            { key: 'this-month', label: t('reports.thisMonth') },
            { key: 'last-month', label: t('reports.lastMonth') },
            { key: 'this-year', label: t('reports.thisYear') },
            { key: 'all', label: t('reports.allTime') },
          ] as const
        ).map((preset) => (
          <Chip
            key={preset.key}
            label={preset.label}
            size="small"
            variant={activePreset === preset.key ? 'filled' : 'outlined'}
            color={activePreset === preset.key ? 'primary' : 'default'}
            onClick={() => handlePresetClick(preset.key)}
          />
        ))}
        {dateError && (
          <Typography variant="caption" color="error" sx={{ marginInlineStart: 1 }}>
            {dateError}
          </Typography>
        )}
      </Box>

      {/* Summary Cards */}
      <Box sx={{ mb: 3 }}>
        <ReportsSummaryCards
          revenue={summary.revenueHT}
          cogs={summary.cogs}
          grossProfit={summary.grossProfit}
          operatingExpenses={summary.operatingExpenses}
          netProfit={summary.netProfit}
          outstandingBalance={summary.outstandingBalance}
        />
      </Box>

      {/* Charts */}
      <Grid container spacing={3} sx={{ mb: 3 }}>
        <Grid size={{ xs: 12, lg: 8 }}>
          <ReportsRevenueExpensesChart
            title={t('reports.revenueVsExpenses')}
            subheader={t('reports.monthlyComparison')}
            chart={{
              categories: monthlyData.categories,
              series: [
                { name: t('reports.revenue'), data: monthlyData.revenueSeries },
                { name: t('reports.expenses'), data: monthlyData.expensesSeries },
              ],
            }}
          />
        </Grid>

        <Grid size={{ xs: 12, lg: 4 }}>
          <ReportsProfitMarginChart
            title={t('reports.profitMargin')}
            subheader={t('reports.monthlyTrend')}
            chart={{
              categories: monthlyData.categories,
              series: monthlyData.profitMargin,
            }}
          />
        </Grid>
      </Grid>

      {/* Breakdown Tabs */}
      <ReportsBreakdownTabs
        invoices={filteredInvoices}
        clients={clients}
        suppliers={suppliers}
        expenses={filteredExpenses}
        inventory={products}
      />
    </DashboardContent>
  );
}
