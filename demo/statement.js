// كشف حساب العميل: حركات مدين/دائن ورصيد. الرصيد النهائي لازم يساوي «المستحق» المحسوب من الأقساط + الأرصدة الافتتاحية
const no = (id) => String(id).slice(0, 6).toUpperCase();

export function statementRows({ contracts, installments, payments = [], returns = [], openings = [] }) {
  const rows = [];
  const add = (date, label, debit, credit, order) => { if (debit || credit) rows.push({ date: date || '', label, debit, credit, order }); };

  for (const o of openings.filter((x) => x.status === 'posted')) {
    add(o.date, 'رصيد افتتاحي', o.type === 'credit' ? 0 : o.amount, o.type === 'credit' ? o.amount : 0, 0);
  }

  for (const k of contracts.filter((x) => x.status !== 'cancelled')) {
    const mine = installments.filter((i) => i.contractId === k.id);
    if (!mine.length) continue;
    const start = rows.length;
    const scheduled = mine.reduce((s, i) => s + (i.originalAmount ?? i.amount), 0);
    const down = k.schemaVersion === 2 ? k.downPayment || 0 : 0;
    const date = k.saleDate || mine.map((i) => i.dueDate).sort()[0];
    add(date, `عقد #${no(k.id)} (شامل الفوايد)`, scheduled + down, 0, 1);
    add(date, `مقدم عقد #${no(k.id)}`, 0, down, 2);

    const numberOf = new Map(mine.map((i) => [i.id, i.number]));
    for (const p of payments.filter((x) => x.contractId === k.id && !String(x.type || '').startsWith('down'))) {
      const applied = p.appliedAmount ?? p.amount ?? 0, fine = p.finePart || 0;
      const part = numberOf.has(p.installmentId) ? ` قسط ${numberOf.get(p.installmentId)}` : '';
      const tail = `${part} · #${no(k.id)}`;
      if (applied + fine >= 0) {
        add(p.date, `غرامة تأخير${tail}`, fine, 0, 3);
        add(p.date, `تحصيل${tail}`, 0, applied + fine, 4);
      } else {
        add(p.date, `عكس تحصيل${tail}`, -(applied + fine), 0, 5);
        add(p.date, `إلغاء غرامة${tail}`, 0, -fine, 6);
      }
    }
    for (const r of returns.filter((x) => x.contractId === k.id)) {
      add(r.date, `مرتجع مبيعات #${no(k.id)}`, 0, (r.principalSettled || 0) + (r.interestSettled || 0) + (r.interestCancelled || 0), 7);
    }

    // أي فرق (تحصيلات قديمة من غير مستند، أو مرتجع الموظف ما يقدرش يقرأ مستنده) يظهر بسطر واضح
    const expected = mine.reduce((s, i) => s + Math.max(0, i.amount - (i.paidAmount || 0)), 0);
    const have = rows.slice(start).reduce((s, x) => s + x.debit - x.credit, 0);
    const diff = have - expected;
    if (diff) {
      const credited = mine.some((i) => (i.originalAmount ?? i.amount) > i.amount);
      const when = mine.map((i) => i.paidOn).filter(Boolean).sort().pop() || date;
      add(when, `${credited ? 'خصم مرتجع' : 'تسوية تحصيلات سابقة'} #${no(k.id)}`, diff < 0 ? -diff : 0, diff > 0 ? diff : 0, 8);
    }
  }
  return rows.sort((a, b) => a.date.localeCompare(b.date) || a.order - b.order);
}

// فترة معينة: رصيد أول المدة من كل اللي قبلها، والرصيد بعد كل حركة
export function statementPeriod(rows, from = '', to = '') {
  const opening = rows.filter((r) => from && r.date < from).reduce((s, r) => s + r.debit - r.credit, 0);
  let balance = opening, debit = 0, credit = 0;
  const list = rows.filter((r) => (!from || r.date >= from) && (!to || r.date <= to)).map((r) => {
    debit += r.debit; credit += r.credit; balance += r.debit - r.credit;
    return { ...r, balance };
  });
  return { opening, debit, credit, balance, rows: list };
}
