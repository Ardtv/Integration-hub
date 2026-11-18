#!/usr/bin/env node
// Показывает, какой заказ хаб создал бы на складе фулфилмента для сделки amo. Ничего не отправляет.
// Справочники кабинета (товары, город, тариф, служба доставки) читаются по-настоящему.
//   npm run build && node scripts/ff-preview.js <id сделки>
require('dotenv').config({ path: __dirname + '/../.env', quiet: true });
const { Pool } = require('pg');
const { loadConfig } = require('../dist/config/config');
const { Store } = require('../dist/store/store');
const { buildGateways } = require('../dist/gateways/real');
const { readIntent } = require('../dist/services/intent');
const { buildFfOrder } = require('../dist/services/ff-order');

(async () => {
    const dealId = Number(process.argv[2]);
    if (!dealId) { console.error('Укажите id сделки: node scripts/ff-preview.js 69313203'); process.exit(1); }
    const cfg = loadConfig({ ...process.env, SHIPMENT_CHANNEL: 'ff' });
    const pool = new Pool({
        host: process.env.DB_HOST || 'localhost', port: parseInt(process.env.DB_PORT || '5432', 10),
        database: process.env.DB_NAME, user: process.env.DB_USER, password: process.env.DB_PASSWORD
    });
    const store = new Store(pool);
    const gw = buildGateways(cfg, store);
    try {
        const deal = await gw.amo.getDeal(dealId);
        if (!deal) throw new Error(`Сделка ${dealId} не найдена в amo`);
        const intent = readIntent(deal, cfg);
        const map = await store.getProductMap(deal.items.map(i => i.amo_product_id));
        console.log(`Сделка ${dealId}: ${deal.items.length} товар(ов), ${intent.deliveryType === 'pvz' ? 'ПВЗ ' + intent.pvzCode : 'до двери, ' + intent.city}`);
        const body = await buildFfOrder(deal, intent, map, cfg, gw.ff);
        console.log(JSON.stringify(body, null, 2));
    } catch (e) {
        console.log(`Заказ не собрался:\n• ${e.message}`);
    } finally {
        await pool.end();
    }
})();
