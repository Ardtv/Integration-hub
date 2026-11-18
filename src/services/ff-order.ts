import { HubConfig } from '../config/config';
import { AmoDeal, FfGateway } from '../gateways/types';
import { ProductMapRow } from '../store/store';
import { ShipmentIntent, normalizePhone } from './intent';

/** Ошибка данных сделки: заказ на складе создать нельзя, нужен менеджер. */
export class FfDataError extends Error {}

/** Склад фулфилмента и отправитель по полю «Склад» сделки (FF_BY_WAREHOUSE). */
export function pickFfWarehouse(deal: AmoDeal, cfg: HubConfig): { name: string; warehouse: number; sender: number } | null {
    const wf = cfg.amo.fields.warehouse;
    const value = String((wf && deal.fields?.[String(wf)]) || '').trim().toLowerCase();
    if (!value) return null;
    const hit = Object.entries(cfg.ff.byWarehouse).find(([k]) => value.includes(k.trim().toLowerCase()));
    return hit ? { name: hit[0], warehouse: Number(hit[1].warehouse), sender: Number(hit[1].sender) } : null;
}

/**
 * Тело заказа для кабинета фулфилмента СДЭК (POST /api/products/order).
 * Поля shop, extId, paymentState, orderProducts {productOffer, count, price},
 * eav.order-reserve-warehouse и deliveryRequest {deliveryService, rate} — по примеру из справки СДЭК Фулфилмент.
 * Допущение до сверки с настоящим заказом: адрес (address.locality, address.notFormal),
 * отправитель (deliveryRequest.sender) и ПВЗ (deliveryRequest.servicePoint). Поправки — через FF_ORDER_EXTRA_JSON.
 */
export async function buildFfOrder(deal: AmoDeal, intent: ShipmentIntent, map: Map<number, ProductMapRow>, cfg: HubConfig, ff: FfGateway): Promise<Record<string, any>> {
    const errors: string[] = [];
    if (!cfg.ff.shopId) errors.push('Не задан магазин фулфилмента (FF_SHOP_ID)');
    const wh = pickFfWarehouse(deal, cfg);
    if (!wh) errors.push('Не определён склад фулфилмента: заполните «Склад» (Астана или Алматы) или настройте FF_BY_WAREHOUSE');

    const skus = deal.items.map(it => map.get(it.amo_product_id)?.cdek_sku).filter(Boolean) as string[];
    const offers = skus.length ? await ff.offersBySku(skus) : new Map<string, { id: number; stock: Record<string, number> }>();
    // Сколько каждого артикула нужно всего: один товар склада может стоять в сделке несколькими позициями amo.
    const need: Record<string, number> = {};
    for (const it of deal.items) { const sku = map.get(it.amo_product_id)?.cdek_sku; if (sku) need[sku] = (need[sku] || 0) + it.quantity; }
    const reported = new Set<string>();
    const orderProducts = deal.items.map(it => {
        const sku = map.get(it.amo_product_id)?.cdek_sku;
        const offer = sku ? offers.get(sku) : undefined;
        if (!offer) {
            errors.push(`Товара «${it.name || it.amo_product_id}» нет на складе фулфилмента${sku ? ` (артикул ${sku} не найден)` : ''}`);
        } else if (cfg.ff.checkStock && wh && !reported.has(sku!)) {
            const free = offer.stock[String(wh.warehouse)] || 0;
            if (free < need[sku!]) {
                reported.add(sku!);
                errors.push(`На складе фулфилмента «${wh.name}» не хватает «${it.name || sku}»: нужно ${need[sku!]}, в наличии ${free}`);
            }
        }
        return { productOffer: offer?.id, count: it.quantity, price: it.price_minor / 100 };
    });

    const tariff = intent.deliveryType === 'pvz' ? cfg.cdek.tariffPvz : cfg.cdek.tariffDoor;
    const [deliveryService, rate] = await Promise.all([ff.deliveryServiceId(), tariff ? ff.rateId(tariff) : Promise.resolve(null)]);
    if (!deliveryService) errors.push('В кабинете фулфилмента не найдена служба доставки СДЭК (FF_DELIVERY_SERVICE_ID)');
    if (!rate) errors.push(`В кабинете фулфилмента не найден тариф СДЭК ${tariff ?? '(не задан CDEK_TARIFF_DOOR/PVZ)'}`);

    let address: Record<string, any> | undefined;
    let servicePoint: number | null = null;
    if (intent.deliveryType === 'pvz') {
        servicePoint = intent.pvzCode ? await ff.servicePointId(intent.pvzCode) : null;
        if (!servicePoint) errors.push(`ПВЗ «${intent.pvzCode || ''}» не найден в кабинете фулфилмента`);
    } else {
        const locality = intent.city ? await ff.localityId(intent.city) : null;
        if (!locality) errors.push(`Город «${intent.city || ''}» не найден в справочнике кабинета фулфилмента`);
        address = { locality, notFormal: intent.address };
    }

    if (errors.length) throw new FfDataError(errors.join('\n• '));

    const body: Record<string, any> = {
        profile: { name: deal.contact.name || deal.name || 'Получатель', ...(deal.contact.email ? { email: deal.contact.email } : {}) },
        phone: normalizePhone(deal.contact.phone),
        shop: cfg.ff.shopId,
        extId: String(deal.id),
        paymentState: cfg.ff.paymentState,
        comment: `amoCRM сделка ${deal.id}`,
        orderProducts,
        eav: { 'order-reserve-warehouse': wh!.warehouse },
        ...(address ? { address } : {}),
        deliveryRequest: {
            deliveryService,
            rate,
            sender: wh!.sender,
            ...(servicePoint ? { servicePoint } : {})
        }
    };
    return { ...body, ...cfg.ff.extra };
}
