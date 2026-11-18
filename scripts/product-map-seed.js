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

// ID товара amo → артикул склада
const MAP = [
    [1998919, 'Mind booster 120 капсул', 'SKU001'],
    [1998911, 'Body booster 120 капсул', 'SKU002'],
    [1998915, 'Mind drops 15ml', 'SKU003'],
    [1998905, 'Body drops 15ml', 'SKU004'],
    [1998897, 'Mind drops 30ml', 'SKU005'],
    [1998913, 'Mind drops 30ml (в новой упаковке)', 'SKU005'],
    [1901096, 'Mind Drops 30мл.', 'SKU005'],
    [1998907, 'Body drops 30ml', 'SKU006'],
    [1998895, 'Body drops 30ml (в новой упаковке)', 'SKU006'],
    [1901094, 'Body Drops 30мл.', 'SKU006'],
    [1998929, 'Full energy drops 15ml', 'SKU007'],
    [1998923, 'Brain storm 15ml', 'SKU008'],
    [1998935, 'Zen mode 15ml', 'SKU009'],
    [1998927, 'Full energy drops 30ml', 'SKU010'],
    [1998921, 'Brain storm drops 30ml', 'SKU011'],
    [1998933, 'Zen mode drops 30ml', 'SKU012'],
    [1998901, 'Zeep`s men`s health NEW', 'SKU013'],
    [1998903, 'Zeep`s relax time NEW', 'SKU014'],
    [1998899, 'Zeep`s focus energy berry NEW', 'SKU015']
    // Не заполнены, ждут подтверждения заказчика:
    //   1797619 Zeep's Citrus  — это Men's Health (SKU013)?
    //   1797617 Zeep's Fruits  — это Relax Time (SKU014)?
    // Нет на складе СДЭК: drops 60ml, всё «80 капсул», Не Пиво, Не Вино, SUPERCOFEE, Chiters.
];

(async () => {
    const apply = process.argv.includes('--apply');
    for (const [id, name, sku] of MAP) console.log(`${id}  ${name}  →  ${sku}  ${SKU[sku][0]}  ${SKU[sku][1]} г`);
    if (!apply) { console.log('\nПредварительный просмотр. Для записи добавьте --apply.'); return; }
    const pool = new Pool({
        host: process.env.DB_HOST, port: Number(process.env.DB_PORT) || 5432,
        database: process.env.DB_NAME, user: process.env.DB_USER, password: process.env.DB_PASSWORD
    });
    for (const [id, name, sku] of MAP) {
        await pool.query(
            `INSERT INTO product_map (amo_product_id, amo_name, cdek_sku, weight_g) VALUES ($1, $2, $3, $4)
             ON CONFLICT (amo_product_id) DO UPDATE SET cdek_sku = EXCLUDED.cdek_sku, weight_g = EXCLUDED.weight_g,
                 amo_name = COALESCE(product_map.amo_name, EXCLUDED.amo_name), updated_at = now()`,
            [id, name, sku, SKU[sku][1]]
        );
    }
    console.log(`\nЗаписано: ${MAP.length}`);
    await pool.end();
})().catch(e => { console.error(e.message); process.exit(1); });
