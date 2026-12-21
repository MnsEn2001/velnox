import { ShippopSandboxRates } from "../services/api/src/shipping/shippop-sandbox.ts";

// Opt-in read-only price request. Never books, labels or sends a shipment.
const env = process.env;
const [fromPostalCode,toPostalCode,weight,width,length,height,...extra]=process.argv.slice(2);
if(env.VELNOX_SHIPPOP_QA!=="1"||env.APP_ENV!=="staging"||!env.SHIPPOP_STAGING_API_KEY||
  !env.SHIPPOP_STAGING_ALLOWED_COURIERS||!fromPostalCode||!toPostalCode||
  ![weight,width,length,height].every(x=>x&&/^\d+$/.test(x))||extra.length) {
  console.error("Set staging, VELNOX_SHIPPOP_QA=1, sandbox credential and allowed couriers, then pass origin/destination postcodes, grams, width/length/height in cm. No request sent.");
  process.exitCode=2;
} else {
  try {
    const rates=new ShippopSandboxRates({appEnv:env.APP_ENV,enabled:true,
      key:env.SHIPPOP_STAGING_API_KEY,
      allowedCouriers:env.SHIPPOP_STAGING_ALLOWED_COURIERS.split(",").map(x=>x.trim()),
    });
    const result=await rates.quote({fromPostalCode,toPostalCode,weightGrams:Number(weight),
      widthCm:Number(width),lengthCm:Number(length),heightCm:Number(height)});
    console.log(JSON.stringify(result,null,2));
  } catch {
    console.error("No SHIPPOP Sandbox estimate verified. Check credentials, couriers, parcel inputs and provider availability. No production fallback.");
    process.exitCode=1;
  }
}
