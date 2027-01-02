// متابعة الأقساط ورسائل الواتساب: تجميع وصياغة بدون DOM عشان نختبرها. المبالغ بالقروش.
import { installmentStatus } from './installments.js?v=05df65c7b266';
import { addDays } from './dashboard.js?v=05df65c7b266';

export const DEFAULT_TEMPLATES = {
  late: 'السلام عليكم {الاسم} 👋\nعليك {العدد} متأخرة بإجمالي {المبلغ} من تاريخ {التاريخ}.\nتقدر تشوف حسابك من هنا:\n{الرابط}\nشكراً لتعاملك مع {الشركة}.',
  today: 'السلام عليكم {الاسم}، قسطك {المبلغ} ميعاده النهارده.\n{الرابط}',
  before: 'السلام عليكم {الاسم}، بنفكرك إن قسطك {المبلغ} ميعاده {التاريخ}.\n{الرابط}',
};

export function templatesOf(cfg = {}) {
  const days = Math.round(Number(cfg.remindDays));
  return {
    late: cfg.templateLate || DEFAULT_TEMPLATES.late,
    today: cfg.templateToday || DEFAULT_TEMPLATES.today,
    before: cfg.reminderTemplate || DEFAULT_TEMPLATES.before,
    days: days >= 1 && days <= 30 ? days : 3,
  };
}

export const countText = (n) => (n === 1 ? 'قسط واحد' : n === 2 ? 'قسطين' : n <= 10 ? `${n} أقساط` : `${n} قسط`);

// من غير رابط: سطر الرابط بيتشال، ومعاه السطر اللي قبله لو كان بيقدمه (آخره «:»)
export function fillMessage(template, vars) {
  let lines = String(template).split('\n');
  if (!vars['الرابط']) {
    lines = lines.filter((l, i) => !((l.trim().endsWith(':') && (lines[i + 1] || '').includes('{الرابط}'))));
    lines = lines.map((l) => l.replace(/\s*\{الرابط\}/g, '')).filter((l, i, all) => l.trim() || (all[i - 1] || '').trim());
  }
  return lines.join('\n').replace(/\{([^}]+)\}/g, (_, k) => vars[k] ?? '').trim();
}

export const liveOnly = (contracts, installments) => installments.filter((i) => {
  const c = contracts.get(i.contractId);
  return c && c.status !== 'cancelled';
});

export function followRows(contracts, installments, todayStr) {
  return liveOnly(contracts, installments).map((i) => {
    const c = contracts.get(i.contractId);
    return { i, c, s: installmentStatus(i, c.terms || {}, todayStr) };
  }).sort((a, b) => a.i.dueDate.localeCompare(b.i.dueDate) || a.i.number - b.i.number);
}

export const TABS = ['late', 'today', 'next', 'paid'];
export function tabOf(row, todayStr) {
  if (row.s.status === 'paid') return 'paid';
  if (row.i.dueDate < todayStr) return 'late';
  return row.i.dueDate === todayStr ? 'today' : 'next';
}
export const soon = (row, todayStr, days) => row.i.dueDate > todayStr && row.i.dueDate <= addDays(todayStr, days);

// سطر واحد لكل عميل، الأقدم تأخيراً فوق
export function byClient(rows) {
  const map = new Map();
  for (const r of rows) {
    const id = r.c.clientId || r.c.customerName || r.i.contractId;
    if (!map.has(id)) map.set(id, { id, clientId: r.c.clientId || '', name: r.c.customerName || '—', items: [], due: 0, fine: 0 });
    const g = map.get(id);
    g.items.push(r);
    g.due += r.s.totalDue;
    g.fine += r.s.fine;
  }
  const list = [...map.values()];
  for (const g of list) { g.oldest = g.items[0].i.dueDate; g.daysLate = Math.max(...g.items.map((r) => r.s.daysLate)); }
  return list.sort((a, b) => a.oldest.localeCompare(b.oldest) || a.name.localeCompare(b.name, 'ar'));
}

// التحصيل بيبدأ بالقسط اللي عليه الدور في أقدم عقد
export function collectTarget(group, rows) {
  const first = group.items[0];
  const open = rows.filter((r) => r.i.contractId === first.i.contractId && r.s.status !== 'paid');
  const next = first.c.schemaVersion === 2 && first.c.balance ? open.find((r) => r.i.number === first.c.balance.nextIdx) : null;
  return next || open[0] || first;
}
