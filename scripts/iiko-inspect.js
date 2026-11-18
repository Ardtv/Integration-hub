#!/usr/bin/env node
// Только чтение из IIKO: склады, состав последнего документа списания, справочники.
// Нужен, чтобы заполнить IIKO_STORE_ID, IIKO_EXPENSE_ACCOUNT_ID, IIKO_DEFAULT_UNIT_ID.
//   node scripts/iiko-inspect.js 2>/dev/null
require('dotenv').config({ path: __dirname + '/../.env', quiet: true });
const I = require('../connectors/iiko/iiko-client');
const o = process.env.IIKO_ORGANIZATION_ID;
const short = v => JSON.stringify(v).slice(0, 1500);

async function attempt(title, path, bodies) {
    for (const body of bodies) {
        try {
            const r = await I._request('POST', path, body);
            console.log(`\n=== ${title} (${path}): OK`);
            console.log(short(r));
            return r;
        } catch (e) {
            const st = e.response?.status;
            if (st === 404) { console.log(`\n=== ${title} (${path}): метода нет`); return null; }
            console.log(`\n=== ${title} (${path}): ${st || ''} ${JSON.stringify(e.response?.data || e.message).slice(0, 200)}`);
        }
    }
    return null;
}

(async () => {
    const stock = await I.getStockBalance(o);
    const stores = {};
    for (const i of stock.items || []) {
        const s = (stores[i.storeId] = stores[i.storeId] || { items: 0, units: 0 });
        s.items++; s.units += Number(i.quantity) || 0;
    }
    console.log('=== Склады с остатками: storeId | позиций | штук всего');
    for (const [id, s] of Object.entries(stores)) console.log(`${id} | ${s.items} | ${s.units}`);

    const to = new Date(), from = new Date(to - 120 * 864e5);
    const docs = (await I.getWriteoffDocuments(o, from.toISOString().slice(0, 10), to.toISOString().slice(0, 10))) || [];
    console.log(`\n=== Списания за 120 дней: ${docs.length}. Склад | статья | номер | комментарий`);
    for (const d of docs) console.log(`${d.storeFrom} | ${d.expenseAccount} | ${d.number} | ${d.comment || ''}`);

    const last = docs.find(d => !d.deleted);
    if (last) {
        await attempt('Состав документа списания', '/api/inventory/v1/writeoff_document/by_id', [
            { organizationId: o, documentId: last.documentId },
            { organizationIds: [o], documentIds: [last.documentId] }
        ]);
    }
    await attempt('Склады', '/api/inventory/v1/store/list', [{ organizationId: o }, { organizationIds: [o] }]);
    await attempt('Склады', '/api/inventory/v1/stores/list', [{ organizationId: o }, { organizationIds: [o] }]);
    await attempt('Единицы измерения', '/api/inventory/v1/measure_unit/list', [{ organizationId: o }, { organizationIds: [o] }]);
    await attempt('Счета (статьи)', '/api/inventory/v1/account/list', [{ organizationId: o }, { organizationIds: [o] }]);
})().catch(e => { console.log('Ошибка', e.response?.status, JSON.stringify(e.response?.data || e.message).slice(0, 300)); });
