import { VelnoxError, type Actor } from "@velnox/business-core";
import type { StagingOrderService } from "../staging-order/staging-order.service.js";
import type { StripeSandboxCheckout } from "./stripe-sandbox.js";

/** No controller is exposed until the sandbox flow has been verified against Stripe. */
export class SandboxCheckoutCoordinator {
  constructor(
    private readonly orders:Pick<StagingOrderService,"prepareSandboxPayment"|"bindSandboxSession"|"getBoundSandboxCheckout"|"reconcileSandboxPayment">,
    private readonly stripe:Pick<StripeSandboxCheckout,"verifyAccount"|"reopen"|"create"|"verifyWebhook"|"retrieve">,
  ) {}

  async start(actor:Actor, orderId:string) {
    await this.stripe.verifyAccount(true);
    const attempt=await this.orders.prepareSandboxPayment(actor,orderId,"sandbox");
    if(attempt.state!=="creating"&&attempt.state!=="open") {
      throw new VelnoxError("CONFLICT","checkout is no longer open");
    }
    // Stripe retries use the exact saved key/amount/expiration. The adapter never
    // retries a request after that immutable window is no longer valid.
    const seen=attempt.sessionId ? await this.stripe.reopen(attempt.sessionId,attempt) : await this.stripe.create(attempt);
    await this.orders.bindSandboxSession(actor,attempt,seen);
    return {checkoutUrl:seen.url};
  }

  async webhook(raw:Buffer, signature:string) {
    const event=this.stripe.verifyWebhook(raw,signature);
    if(!event) return { outcome:"ignored" };
    const attempt=await this.orders.getBoundSandboxCheckout(event.orderId,event.attemptKey,event.sessionId);
    const seen=await this.stripe.retrieve(event.sessionId,attempt);
    return {outcome:await this.orders.reconcileSandboxPayment(attempt,seen,event.eventId)};
  }
}
