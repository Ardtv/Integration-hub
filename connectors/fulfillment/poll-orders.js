// Опрос заказов на складе фулфилмента СДЭК (cron, раз в 10 минут).
// Состояние заказа и трек-номер передаются в хаб тем же событием, что и статус СДЭК:
// cdek_uuid = "ff:<id заказа>", code = состояние заказа в кабинете (или FF_STATE_MAP).
// Какие состояния означают «отгружен», «доставлен», «возврат», задаётся в CDEK_SHIPPED_CODES,
// CDEK_DELIVERED_CODES, CDEK_RETURNED_CODES (сверить по первому реальному заказу).
//   node connectors/fulfillment/poll-orders.js [--print]   --print: только показать состояния, в хаб не слать
require('dotenv').config({ path: __dirname + '/../../.env', quiet: true });
const { Pool } = require('pg');
const Ff = require('./orderadmin-client');
const HubClient = require('../shared/hub-client');
const { EVENTS } = require('../shared/events');

const print = process.argv.includes('--print');
let stateMap = {};
try { stateMap = JSON.parse(process.env.FF_STATE_MAP || '{}'); } catch { console.error('FF_STATE_MAP должен быть JSON-объектом'); }

function toEvent(o) {
    const dr = o?._embedded?.deliveryRequest || o?.deliveryRequest || {};
    const state = String(o.state || '');
    const code = String(stateMap[state] || state).toUpperCase();
    const track = dr.trackingNumber ? String(dr.trackingNumber) : null;
    return {
        eventType: EVENTS.CDEK_ORDER_STATUS,
        source: 'ff',
        payload: { cdek_uuid: `ff:${o.id}`, cdek_number: track, code, status_at: o.updated || null },
        operationKey: `ff:${o.id}:${code}:${track || 'na'}`
    };
}

async function main() {
    const pool = new Pool({
        host: process.env.DB_HOST || 'localhost', port: parseInt(process.env.DB_PORT || '5432', 10),
        database: process.env.DB_NAME, user: process.env.DB_USER, password: process.env.DB_PASSWORD
    });
    const { rows } = await pool.query(
        `SELECT deal_id, cdek_uuid FROM shipments
          WHERE cdek_uuid LIKE 'ff:%' AND cdek_uuid NOT LIKE 'ff:dry-%' AND state IN ('cdek_created', 'shipped')
          ORDER BY updated_at LIMIT 100`
    );
    await pool.end();
    let sent = 0, failed = 0;
    for (const { deal_id, cdek_uuid } of rows) {
        try {
            const o = await Ff.get(`/api/products/order/${cdek_uuid.slice(3)}`);
            const ev = toEvent(o);
            if (print) { console.log(`сделка ${deal_id}: заказ ${o.id}, состояние ${o.state}, трек ${ev.payload.cdek_number || '—'}`); continue; }
            const r = await HubClient.sendWithRetry(ev);
            if (r?.status === 'accepted') sent++;
        } catch (e) {
            failed++;
            console.error(`${cdek_uuid}: ${e.response?.status || ''} ${e.message}`);
        }
    }
    console.log(`[${new Date().toISOString()}] Фулфилмент: заказов ${rows.length}, новых состояний ${sent}, ошибок ${failed}`);
    if (failed) process.exitCode = 1;
}

if (require.main === module) main().catch(e => { console.error(e.message); process.exit(1); });
module.exports = { toEvent };
