import { VelnoxError } from "@velnox/business-core";

export interface Offer {
  offerId: string;
  carrierName: string;
  serviceName: string;
  priceSatang: number;
}
type Rate = Offer & { postalPrefix: string };
export interface Shipment {
  storeId: string;
  offers: Offer[];
}
export interface Selection {
  storeId: string;
  offerId: string;
}
const OFFER_ID = /^[a-z0-9][a-z0-9_-]{0,39}$/;
export const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

export function exactly(body: unknown, fields: string[]): Record<string, unknown> {
  if (body === null || typeof body !== "object" || Array.isArray(body) ||
      Object.keys(body).length !== fields.length || fields.some(field => !Object.hasOwn(body, field))) {
    throw new VelnoxError("VALIDATION_FAILED", `send only ${fields.join(", ")}`);
  }
  return body as Record<string, unknown>;
}

export function quoteId(value: unknown): string {
  if (typeof value !== "string" || !UUID.test(value)) {
    throw new VelnoxError("VALIDATION_FAILED", "quoteId must be a UUID");
  }
  return value;
}

export function requestedSelections(input: unknown): Selection[] {
  const list = exactly(input, ["selections"]).selections;
  if (!Array.isArray(list) || list.length < 1 || list.length > 100) {
    throw new VelnoxError("VALIDATION_FAILED", "select exactly one offer per shipment");
  }
  const seen = new Set<string>();
  const result = list.map((entry: unknown) => {
    const { storeId, offerId } = exactly(entry, ["storeId", "offerId"]);
    if (typeof storeId !== "string" || !UUID.test(storeId) ||
        typeof offerId !== "string" || !OFFER_ID.test(offerId) || seen.has(storeId.toLowerCase())) {
      throw new VelnoxError("VALIDATION_FAILED", "select exactly one eligible offer per shipment");
    }
    seen.add(storeId.toLowerCase());
    return { storeId: storeId.toLowerCase(), offerId };
  });
  return result.sort((a,b) => a.storeId.localeCompare(b.storeId));
}

export function shippingOffers(env: string, config: string | undefined, postalCode: string): Offer[] {
  if (env !== "staging" || !config || config.length > 32000) {
    throw new VelnoxError("DEPENDENCY_UNAVAILABLE", "shipping quotes are not enabled");
  }
  let rates: Rate[];
  try {
    const parsed: unknown = JSON.parse(config);
    if (!Array.isArray(parsed) || parsed.length < 1 || parsed.length > 50) throw new Error();
    rates = parsed.map((item: unknown) => {
      const {offerId, carrierName, serviceName, priceSatang, postalPrefix} = exactly(item, [
        "offerId", "carrierName", "serviceName", "priceSatang", "postalPrefix",
      ]);
      if (typeof offerId !== "string" || !OFFER_ID.test(offerId) ||
          typeof carrierName !== "string" || !validLabel(carrierName) ||
          typeof serviceName !== "string" || !validLabel(serviceName) ||
          typeof priceSatang !== "number" || !Number.isSafeInteger(priceSatang) || priceSatang < 0 || priceSatang > 1_000_000 ||
          typeof postalPrefix !== "string" || !/^[0-9]{1,5}$/.test(postalPrefix)) throw new Error();
      return {offerId, carrierName, serviceName, priceSatang, postalPrefix};
    });
    if (new Set(rates.map(rate => rate.offerId)).size !== rates.length) throw new Error();
  } catch {
    throw new VelnoxError("DEPENDENCY_UNAVAILABLE", "invalid staging shipping configuration");
  }
  const eligible = rates.filter(rate => postalCode.startsWith(rate.postalPrefix))
    .map(({offerId, carrierName, serviceName, priceSatang}) => ({offerId, carrierName, serviceName, priceSatang}))
    .sort((a,b) => a.offerId.localeCompare(b.offerId));
  if (!eligible.length) throw new VelnoxError("CONFLICT", "no configured staging shipping offer for destination");
  return eligible;
}

function validLabel(label: string) {
  return label === label.trim() && label.length >= 1 && label.length <= 80 && !/[\p{Cc}\p{Cf}<>]/u.test(label);
}
