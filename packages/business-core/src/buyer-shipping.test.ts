import { describe, expect, it } from "vitest";
import { confirmBuyerShipping, type BuyerShippingQuote } from "./buyer-shipping.js";

const offer = (id: string, carrierId: string, feeSatang: number) =>
  ({ id, carrierId, serviceId: "tracked", feeSatang, etaMinDays: 1, etaMaxDays: 3, expiresAtMs: 60 });
const quote: BuyerShippingQuote = {
  quoteId: "q", buyerId: "buyer", cartRevision: "cart1", destinationRevision: "dest1", expiresAtMs: 100,
  groups: [{ id: "a", offers: [offer("x", "first", 2500), offer("y", "other", 4800)] },
    { id: "b", offers: [offer("z", "third", 3100)] }],
};
const input = { quote, actorUserId: "buyer", cartRevision: "cart1", destinationRevision: "dest1", nowMs: 30,
  selections: [{ groupId: "a", offerId: "y" }, { groupId: "b", offerId: "z" }] };
describe("buyer owns carrier choice", () => {
  it("honors explicit choice (not cheapest) and uses server prices for both shipments", () => {
    const result = confirmBuyerShipping(input);
    expect(result.shipments.map(s => s.carrierId)).toEqual(["other", "third"]);
    expect(result.totalShippingSatang).toBe(7900);
    expect(Object.isFrozen(result.shipments[0])).toBe(true);
  });
  it("rejects seller or other account changing the carrier", () => {
    expect(() => confirmBuyerShipping({ ...input, actorUserId: "seller" })).toThrow(/only the buyer/);
  });
  it("rejects wrong group, duplicate group, and absent choice without substituting", () => {
    for (const selections of [
      [{ groupId: "a", offerId: "z" }, { groupId: "b", offerId: "z" }],
      [{ groupId: "a", offerId: "y" }, { groupId: "a", offerId: "x" }],
      [{ groupId: "b", offerId: "z" }],
    ]) expect(() => confirmBuyerShipping({ ...input, selections })).toThrow();
  });
  it("requires reconfirmation after expiry or changed cart/destination", () => {
    for (const changes of [{ nowMs: 60 }, { nowMs: 100 }, { cartRevision: "cart2" }, { destinationRevision: "dest2" }]) {
      expect(() => confirmBuyerShipping({ ...input, ...changes })).toThrow(/quote again|expired/);
    }
  });
  it("does not accept a client-supplied price", () => {
    const tampered = [{ groupId: "a", offerId: "y", feeSatang: 1 }, input.selections[1]!];
    expect(confirmBuyerShipping({ ...input, selections: tampered }).totalShippingSatang).toBe(7900);
  });
});
