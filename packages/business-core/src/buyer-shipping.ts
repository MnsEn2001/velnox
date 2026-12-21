import { VelnoxError } from "./errors.js";
import { assertSatang, sumSatang, type Satang } from "./money.js";

export interface CarrierOffer {
  readonly id: string;
  readonly carrierId: string;
  readonly serviceId: string;
  readonly feeSatang: Satang;
  readonly etaMinDays: number;
  readonly etaMaxDays: number;
  readonly expiresAtMs: number;
}
export interface ShippingGroup {
  readonly id: string;
  readonly offers: readonly CarrierOffer[];
}
export interface BuyerShippingQuote {
  readonly buyerId: string;
  readonly quoteId: string;
  readonly cartRevision: string;
  readonly destinationRevision: string;
  readonly expiresAtMs: number;
  readonly groups: readonly ShippingGroup[];
}
export interface ShippingSelection {
  readonly groupId: string;
  readonly offerId: string;
}

function unique<T extends { id: string }>(items: readonly T[]): Map<string, T> {
  const map = new Map<string, T>();
  for (const item of items) {
    if (!item.id || map.has(item.id)) throw new VelnoxError("INVARIANT_VIOLATION", "duplicate or empty shipping identifier");
    map.set(item.id, item);
  }
  return map;
}

function available(until: number, now: number): boolean {
  return Number.isSafeInteger(until) && until > now;
}

/** Input quote is loaded from server storage, never deserialized from buyer input.
 * Call with authenticated buyer ID and live revisions in the same transaction as order creation.
 * Only buyer-selected opaque offer IDs cross the client boundary, not prices or delivery claims.
 */
export function confirmBuyerShipping(input: {
  readonly quote: BuyerShippingQuote;
  readonly actorUserId: string;
  readonly cartRevision: string;
  readonly destinationRevision: string;
  readonly selections: readonly ShippingSelection[];
  readonly nowMs: number;
}) {
  const { quote, actorUserId, nowMs, selections } = input;
  if (!actorUserId || actorUserId !== quote.buyerId) throw new VelnoxError("FORBIDDEN", "only the buyer may confirm shipping");
  if (!Number.isSafeInteger(nowMs) || nowMs < 0) throw new VelnoxError("INVARIANT_VIOLATION", "invalid checkout clock");
  if (!available(quote.expiresAtMs, nowMs) || input.cartRevision !== quote.cartRevision || input.destinationRevision !== quote.destinationRevision) {
    throw new VelnoxError("QUOTE_EXPIRED", "shipping options changed; quote again and ask the buyer to reconfirm");
  }
  const groups = unique(quote.groups);
  if (groups.size === 0 || selections.length !== groups.size) throw new VelnoxError("VALIDATION_FAILED", "choose shipping for every shipment");
  const taken = new Set<string>();
  const shipments = selections.map(({ groupId, offerId }) => {
    const group = groups.get(groupId);
    if (!group || taken.has(groupId)) throw new VelnoxError("VALIDATION_FAILED", "invalid or duplicate shipment selection");
    taken.add(groupId);
    const offer = unique(group.offers).get(offerId);
    if (!offer) throw new VelnoxError("VALIDATION_FAILED", "shipping option is not available for this shipment");
    if (!available(offer.expiresAtMs, nowMs)) throw new VelnoxError("QUOTE_EXPIRED", "shipping option expired; buyer confirmation required");
    if (!offer.carrierId || !offer.serviceId || !Number.isSafeInteger(offer.etaMinDays) || !Number.isSafeInteger(offer.etaMaxDays) || offer.etaMinDays < 0 || offer.etaMaxDays < offer.etaMinDays) {
      throw new VelnoxError("INVARIANT_VIOLATION", "invalid server carrier offer");
    }
    return Object.freeze({
      groupId, offerId: offer.id, carrierId: offer.carrierId, serviceId: offer.serviceId,
      feeSatang: assertSatang(offer.feeSatang), etaMinDays: offer.etaMinDays, etaMaxDays: offer.etaMaxDays,
    });
  });
  return Object.freeze({
    buyerId: actorUserId, quoteId: quote.quoteId,
    confirmedAtMs: nowMs, shipments: Object.freeze(shipments),
    totalShippingSatang: sumSatang(shipments.map(s => s.feeSatang)),
  });
}
