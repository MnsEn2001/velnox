import {expect,it,vi} from "vitest";
import type {Actor} from "@velnox/business-core";
import {SandboxCheckoutCoordinator} from "./sandbox-checkout-coordinator.js";
import type {ObservedCheckout,SavedCheckout} from "./stripe-sandbox.js";

const actor = {userId:"11111111-1111-4111-8111-111111111111"} as Actor;
const saved:SavedCheckout={
  orderId:"22222222-2222-4222-8222-222222222222",idempotencyKey:"33333333-3333-4333-8333-333333333333",
  payableSatang:51400,currency:"thb",expiresAtSeconds:2000000000,
};
const open={observation:"open",sessionId:"cs_test_QA",paymentIntentId:null,url:"https://checkout.stripe.com/c/pay/cs_test_QA"} as const;
const event={eventId:"evt_QA",sessionId:open.sessionId,orderId:saved.orderId,attemptKey:saved.idempotencyKey};
const paid:ObservedCheckout={observation:"paid",sessionId:open.sessionId,paymentIntentId:"pi_QA"};

function setup() {
  const orders={
    prepareSandboxPayment:vi.fn<ConstructorParameters<typeof SandboxCheckoutCoordinator>[0]["prepareSandboxPayment"]>()
      .mockResolvedValue({...saved,state:"creating",sessionId:null,created:true}),
    bindSandboxSession:vi.fn<ConstructorParameters<typeof SandboxCheckoutCoordinator>[0]["bindSandboxSession"]>().mockResolvedValue(undefined),
    getBoundSandboxCheckout:vi.fn<ConstructorParameters<typeof SandboxCheckoutCoordinator>[0]["getBoundSandboxCheckout"]>().mockResolvedValue(saved),
    reconcileSandboxPayment:vi.fn<ConstructorParameters<typeof SandboxCheckoutCoordinator>[0]["reconcileSandboxPayment"]>().mockResolvedValue("paid"),
  };
  const stripe={
    verifyAccount:vi.fn(async (_forCreation?:boolean)=>{}),
    create:vi.fn(async (_attempt:SavedCheckout)=>open),
    reopen:vi.fn(async (_session:string,_attempt:SavedCheckout)=>open),
    verifyWebhook:vi.fn<ConstructorParameters<typeof SandboxCheckoutCoordinator>[1]["verifyWebhook"]>().mockReturnValue(event),
    retrieve:vi.fn(async (_session:string,_attempt:SavedCheckout)=>paid),
  };
  return {orders,stripe,flow:new SandboxCheckoutCoordinator(orders,stripe)};
}

it("does not fence stock or call Checkout until account verification and buyer order ownership pass",async()=>{
  const {flow,orders,stripe}=setup();
  stripe.verifyAccount.mockRejectedValueOnce(new Error("sandbox unavailable"));
  await expect(flow.start(actor,saved.orderId)).rejects.toThrow("sandbox unavailable");
  expect(orders.prepareSandboxPayment).not.toHaveBeenCalled();
  orders.prepareSandboxPayment.mockRejectedValueOnce(new Error("order not found"));
  await expect(flow.start(actor,saved.orderId)).rejects.toThrow("order not found");
  expect(stripe.create).not.toHaveBeenCalled();
});

it("retries the same persisted attempt and does not return a hosted URL until binding succeeds",async()=>{
  const {flow,orders,stripe}=setup();
  orders.bindSandboxSession.mockRejectedValueOnce(new Error("bind unavailable"));
  await expect(flow.start(actor,saved.orderId)).rejects.toThrow("bind unavailable");
  expect(await flow.start(actor,saved.orderId)).toEqual({checkoutUrl:open.url});
  expect(orders.prepareSandboxPayment).toHaveBeenCalledWith(actor,saved.orderId,"sandbox");
  const requests=stripe.create.mock.calls;
  expect(requests).toHaveLength(2);
  for (const [attempt] of requests) expect(attempt).toMatchObject(saved);
  expect(orders.bindSandboxSession).toHaveBeenLastCalledWith(actor,expect.objectContaining(saved),open);
});

it("reopens the exact persisted session and prevents starting terminal orders",async()=>{
  const {flow,orders,stripe}=setup();
  orders.prepareSandboxPayment.mockResolvedValueOnce({...saved,state:"open",sessionId:open.sessionId,created:false});
  expect(await flow.start(actor,saved.orderId)).toEqual({checkoutUrl:open.url});
  expect(stripe.reopen).toHaveBeenCalledWith(open.sessionId,expect.objectContaining(saved));
  orders.prepareSandboxPayment.mockResolvedValueOnce({...saved,state:"paid",sessionId:open.sessionId,created:false});
  await expect(flow.start(actor,saved.orderId)).rejects.toMatchObject({code:"CONFLICT"});
  expect(stripe.reopen).toHaveBeenCalledTimes(1);
  expect(stripe.create).not.toHaveBeenCalled();
});

it("ignores unrelated signed events and never retrieves provider state for an unbound session",async()=>{
  const {flow,orders,stripe}=setup();
  const raw=Buffer.from("fixture event");
  stripe.verifyWebhook.mockReturnValueOnce(null);
  expect(await flow.webhook(raw,"fixture signature")).toEqual({outcome:"ignored"});
  expect(orders.getBoundSandboxCheckout).not.toHaveBeenCalled();
  orders.getBoundSandboxCheckout.mockRejectedValueOnce(new Error("not bound"));
  await expect(flow.webhook(raw,"fixture signature")).rejects.toThrow("not bound");
  expect(stripe.retrieve).not.toHaveBeenCalled();
  expect(orders.reconcileSandboxPayment).not.toHaveBeenCalled();
});

it("reconciles only fresh provider state for the bound tuple and passes the stable provider event ID",async()=>{
  const {flow,orders,stripe}=setup();
  const raw=Buffer.from("fixture event");
  stripe.retrieve.mockRejectedValueOnce(new Error("provider unavailable"));
  await expect(flow.webhook(raw,"fixture signature")).rejects.toThrow("provider unavailable");
  expect(orders.reconcileSandboxPayment).not.toHaveBeenCalled();
  expect(await flow.webhook(raw,"fixture signature")).toEqual({outcome:"paid"});
  expect(orders.getBoundSandboxCheckout).toHaveBeenLastCalledWith(saved.orderId,saved.idempotencyKey,open.sessionId);
  expect(stripe.retrieve).toHaveBeenLastCalledWith(open.sessionId,saved);
  expect(orders.reconcileSandboxPayment).toHaveBeenLastCalledWith(saved,paid,event.eventId);
});
