#!/usr/bin/env node
// Сопоставление товаров каталога amo (18571) с товарами склада фулфилмента СДЭК (SKU001–SKU015).
// Сопоставлено по названиям 18.11.2026; вес — из карточек склада. Спорные позиции не заполняются.
//   node scripts/product-map-seed.js           показать, что будет записано
//   node scripts/product-map-seed.js --apply   записать в product_map (cdek_sku, weight_g, amo_name)
require('dotenv').config({ path: __dirname + '/../.env', quiet: true });
const { Pool } = require('pg');

const SKU = {
    SKU001: ['INSTINCT Mind Booster 120caps', 109],
    SKU002: ['INSTINCT Body Booster 120caps', 113],
    SKU003: ['INSTINCT Mind Drops 15ml', 66],
    SKU004: ['INSTINCT Body Drops 15ml', 67],
    SKU005: ['INSTINCT Mind Drops 30ml', 124],
    SKU006: ['INSTINCT Body Drops 30ml', 124],
    SKU007: ['INSTINCT Full Energy 15ml', 50],
    SKU008: ['INSTINCT Brain Storm 15ml', 50],
    SKU009: ['INSTINCT Zen Mode 15ml', 50],
    SKU010: ['INSTINCT Full Energy 30ml', 103],
    SKU011: ['INSTINCT Brain Storm 30ml', 103],
    SKU012: ['INSTINCT Zen Mode 30ml', 103],
    SKU013: ["INSTINCT Zeep's Men's Health (20pcs)", 50],
    SKU014: ["INSTINCT Zeep's Relax Time (20pcs)", 50],
    SKU015: ["INSTINCT Zeep's Focus & Energy (20pcs)", 50]
};

// ID товара amo → артикул склада фулфилмента → код товара IIKO (sku в меню «Site and bot»)
const MAP = [
    [1998919, 'Mind booster 120 капсул', 'SKU001', '00149'],
    [1998911, 'Body booster 120 капсул', 'SKU002', '00095'],
    [1998915, 'Mind drops 15ml', 'SKU003', '00081'],
    [1998905, 'Body drops 15ml', 'SKU004', '00084'],
    [1998897, 'Mind drops 30ml', 'SKU005', '00066'],
    [1998913, 'Mind drops 30ml (в новой упаковке)', 'SKU005', '00334'],
    [1901096, 'Mind Drops 30мл.', 'SKU005', null],
    [1998907, 'Body drops 30ml', 'SKU006', '00083'],
    [1998895, 'Body drops 30ml (в новой упаковке)', 'SKU006', '00335'],
    [1901094, 'Body Drops 30мл.', 'SKU006', null],
    [1998929, 'Full energy drops 15ml', 'SKU007', '00154'],
    [1998923, 'Brain storm 15ml', 'SKU008', '00155'],
    [1998935, 'Zen mode 15ml', 'SKU009', '00156'],
    [1998927, 'Full energy drops 30ml', 'SKU010', '00080'],
    [1998921, 'Brain storm drops 30ml', 'SKU011', '00071'],
    [1998933, 'Zen mode drops 30ml', 'SKU012', '00076'],
    [1998901, 'Zeep`s men`s health NEW', 'SKU013', '00411'],
    [1998903, 'Zeep`s relax time NEW', 'SKU014', '00412'],
    [1998899, 'Zeep`s focus energy berry NEW', 'SKU015', '00410']
    // Не заполнены, ждут подтверждения заказчика:
    //   1901096 Mind Drops 30мл. и 1901094 Body Drops 30мл. (из МойСклада): в IIKO старая (00066/00083) или новая упаковка (00334/00335)?
    // Zeep's Citrus (1797619) и Fruits (1797617) — это «железо» (IIKO 00260/00172), на складе СДЭК их нет.
    // Нет на складе СДЭК: drops 60ml, всё «80 капсул», Не Пиво, Не Вино, SUPERCOFEE, Chiters.
];

(async () => {
    const apply = process.argv.includes('--apply');
    for (const [id, name, sku, iiko] of MAP) console.log(`${id}  ${name}  →  ${sku}  ${SKU[sku][0]}  ${SKU[sku][1]} г  | IIKO ${iiko || '—'}`);
    if (!apply) { console.log('\nПредварительный просмотр. Для записи добавьте --apply.'); return; }
    const pool = new Pool({
        host: process.env.DB_HOST, port: Number(process.env.DB_PORT) || 5432,
        database: process.env.DB_NAME, user: process.env.DB_USER, password: process.env.DB_PASSWORD
    });
    const iikoIds = new Map((await pool.query(
        `SELECT sku, external_id FROM external_products WHERE external_system = 'iiko'`)).rows.map(r => [r.sku, r.external_id]));
    if (iikoIds.size === 0) console.log('Справочник IIKO пуст: сначала node connectors/iiko/sync-menu.js');
    for (const [id, name, sku, iiko] of MAP) {
        const iikoId = iiko ? iikoIds.get(iiko) || null : null;
        if (iiko && !iikoId) console.log(`IIKO ${iiko} не найден в справочнике для ${name}`);
        await pool.query(
            `INSERT INTO product_map (amo_product_id, amo_name, cdek_sku, weight_g, iiko_product_id) VALUES ($1, $2, $3, $4, $5)
             ON CONFLICT (amo_product_id) DO UPDATE SET cdek_sku = EXCLUDED.cdek_sku, weight_g = EXCLUDED.weight_g,
                 iiko_product_id = COALESCE(EXCLUDED.iiko_product_id, product_map.iiko_product_id),
                 amo_name = COALESCE(product_map.amo_name, EXCLUDED.amo_name), updated_at = now()`,
            [id, name, sku, SKU[sku][1], iikoId]
        );
    }
    console.log(`\nЗаписано: ${MAP.length}`);
    await pool.end();
})().catch(e => { console.error(e.message); process.exit(1); });
